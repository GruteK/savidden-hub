/**
 * Enheternas status till launcherns widget Enheter (Niklas 2026-12-27), action "enheter". Samma uppgifter som kortet Uppkopplade enheter
 * i web/mobil.js, bara läsning och utan platser, nycklar och enhets-id:n. Lämnas bara till en enhet där delen är ikryssad i
 * Mobilkontroll (MOBIL_VALJS_ i Mobil.js).
 *
 * Launcherns lista är långsam och läses om högst var tionde minut, Fjärrhjälps läge ligger i hubben och är alltid färskt.
 */
var ENHETER_CACHE_ = 'en:tel', ENHETER_FARSK_MS_ = 10 * 60000;

/** Det widgeten behöver ur launcherns lista. Kallas även när Mobilkontroll har läst den. */
function enheterSpara_(m) {
  var kopior = {};
  (m.backups || []).forEach(function (b) { if (!kopior[b.deviceId]) kopior[b.deviceId] = b.created; });   // nyaste först
  var v = {
    tid: Date.now(), stabil: Number(m.stable) || 0, regel: m.policy || {},
    ny: (m.versions || []).reduce(function (s, b) { return Math.max(s, Number(b.versionCode) || 0); }, 0),
    tel: (m.phones || []).map(function (p) {
      return { id: p.id, namn: p.name, modell: p.model, sedd: p.seen ? new Date(p.seen).getTime() || 0 : 0, batteri: p.battery, laddar: !!p.charging, bygge: Number(p.versionCode) || 0,
        android: p.android, kanal: p.channel === 'stabil' ? 'stabil' : 'beta', regel: p.update || null, sekundar: !!p.sekundar, franko: !!p.franko, felsok: p.felsok || null,
        kopia: kopior[p.id] ? new Date(kopior[p.id]).getTime() || 0 : 0 };
    })
  };
  CacheService.getScriptCache().put(ENHETER_CACHE_, JSON.stringify(v), 21600);
  return v;
}

/** Svarar launchern inte används den förra listan, upp till sex timmar gammal. */
function enheterLas_() {
  var sparad = null;
  try { sparad = JSON.parse(CacheService.getScriptCache().get(ENHETER_CACHE_) || 'null'); } catch (e) { /* läses om */ }
  if (sparad && Date.now() - sparad.tid < ENHETER_FARSK_MS_) return sparad;
  try { return enheterSpara_(mobilHook_('mobil').mobil); } catch (e) { if (sparad) return sparad; throw e; }
}

/** Telefonen anger "OnePlus CPH2653". Namnen finns i web/enheter/modeller.json, annars i det hubben själv har slagit upp. */
function enheterModeller_(modeller) {
  var cache = CacheService.getScriptCache(), namn = {}, egna = modellVy_();
  try { namn = JSON.parse(cache.get('en:modell') || '{}') || {}; } catch (e) { /* läses om */ }
  if (modeller.some(function (m) { return namn[m] === undefined; })) {
    try {
      var r = UrlFetchApp.fetch('https://grutek.github.io/savidden-hub/enheter/modeller.json', { muteHttpExceptions: true });
      if (r.getResponseCode() === 200) {
        var alla = JSON.parse(r.getContentText()), har = function (k) { return Object.prototype.hasOwnProperty.call(alla, k) ? alla[k] : ''; };
        namn = {};
        modeller.forEach(function (m) { namn[m] = har(m.replace(/^\S+\s+/, '')) || har(m); });
        cache.put('en:modell', JSON.stringify(namn), 21600);
      }
    } catch (e) { /* modellkoden visas så länge */ }
  }
  return function (m) { return namn[m] || egna[m] || m || 'Okänd modell'; };
}

function enheterPlatta_(text) { return /pad|tab|platta|surf|\bopd\d{3,4}|\bsm-[tx]\d|\btb-?[a-z]?\d{3}/i.test(text); }

/** Bygget enheten väntar på, som nasta() i web/mobil.js: { mal } eller { bra: true }. */
function enheterNasta_(p, bygge, d) {
  var mal = p.kanal === 'stabil' ? d.stabil : d.ny, tak = (p.regel || d.regel).maxVersionCode;
  if (!bygge || !mal || bygge > mal) return {};
  return bygge === mal ? { bra: true } : tak && mal > tak ? {} : { mal: mal };
}

/** Kort text om något hindrar Fjärrhjälp, samma villkor som brist() i web/hjalp.js. */
function enheterBrist_(e) {
  var l = e.lage;
  return !e.av && l && (!l.behorig || l.sovNat || l.adbFel || l.batteriUndantag === false || !l.remsa) ? 'Fjärrhjälp behöver ses över' : '';
}

/** Röd när någon styr enheten, orange när ADB är på, som ring() i web/hjalp.js och web/mobil.js. */
function enheterRing_(p, e, nu) {
  var l = e && e.lage, f = p && p.felsok;
  if (e && e.styr) return { ring: 'styrs', ringText: e.styr === 'dator' ? 'Datorn arbetar på enheten' : 'Fjärrstyrs från hubben' };
  var adb = l && l.adb && nu - l.tid < (l.nasta || 180) * 1000 + 180000 || f && !f.vantar && f.till > nu && (f.pa || f.stoppas);
  return adb ? { ring: 'adb', ringText: 'ADB är på' } : {};
}

/** egenId = enheten som frågar, den märks med egen. */
function feedEnheterStatus_(egenId) {
  var d = enheterLas_(), nu = Date.now(), senasteHjalp = (hjalpVersion_() || {}).kod || 0, tagna = {}, rader = [];
  var hj = hjalpVy_().enheter.filter(function (e) { return e.status === 'godkand'; });
  var lika = function (a, b) { return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase(); };
  var namnPa = enheterModeller_(d.tel.concat(hj).map(function (x) { return String(x.modell || ''); }).filter(Boolean));

  function rad(p, e) {
    var l = e && e.lage, appar = l && l.appar || {}, h = l ? l.tid : e && e.sedd || 0, t = p ? p.sedd : 0, senast = Math.max(h, t), ur = l && h >= t && l.batteri >= 0;
    var modell = namnPa(String((p || e).modell || '')), namn = p ? p.namn : e.namn || modell;
    // Launchern hör sällan av sig med släckt skärm. Fjärrhjälp vet vilket bygge som är inlagt.
    var bygge = Math.max(p ? p.bygge : 0, p && Number(appar[HJALP_GK_]) || 0), nasta = p ? enheterNasta_(p, bygge, d) : {}, hjalp = Number(appar[HJALP_APP_]) || 0;
    return Object.assign({
      namn: namn, modell: modell, platta: enheterPlatta_((p || e).modell + ' ' + modell + ' ' + namn), egen: !!p && p.id === egenId,
      kanal: p ? p.kanal : e.grupp === 'ronny' ? e.kanal : '',
      senast: senast, uppeTill: senast + Math.max(15 * 60000, l ? (l.nasta || 180) * 1000 + 180000 : 0),
      batteri: ur ? l.batteri : p && p.batteri != null ? p.batteri : null, laddar: ur ? !!l.laddar : !!(p && p.laddar),
      bygge: bygge || null, vantar: nasta.mal || null, senaste: !!nasta.bra, ronnyhub: !p && Number(appar[HJALP_RONNY_]) || null,
      hjalp: hjalp || null, hjalpVantar: hjalp && senasteHjalp > hjalp ? senasteHjalp : null,
      android: String(p && p.android || l && l.android || '').replace(/\s*\(.*/, ''), kopia: p ? p.kopia || null : null,
      obs: p && p.franko ? 'Kopplas från' : e ? enheterBrist_(e) : ''
    }, enheterRing_(p, e, nu));
  }

  // En rad per apparat: ett extra konto på samma platta är ingen egen apparat, men om det är det som frågar är plattan ändå den egna.
  var egen = d.tel.filter(function (p) { return p.id === egenId; })[0];
  d.tel.filter(function (p) {
    return !p.sekundar || !d.tel.some(function (q) { return !q.sekundar && lika(q.modell, p.modell); });
  }).forEach(function (p) {
    var traff = hj.filter(function (e) { return p.modell && lika(e.modell, p.modell); }), vara = traff.filter(function (e) { return e.grupp !== 'ronny'; });
    if (vara.length) traff = vara;
    var e = traff.length === 1 ? traff[0] : null;   // två av samma modell: gissa inte
    if (e) tagna[e.id] = true;
    if (e && e.grupp === 'ovriga' && p.id !== egenId) return;   // någon annans telefon visas inte på våra
    var r = rad(p, e);
    if (egen && egen.sekundar && lika(egen.modell, p.modell)) r.egen = true;
    rader.push(r);
  });
  // Ronnys platta har ingen GK Launcher och finns bara i Fjärrhjälp
  hj.forEach(function (e) {
    if (!tagna[e.id] && e.grupp !== 'ovriga' && (e.grupp === 'ronny' || !d.tel.some(function (p) { return lika(p.modell, e.modell); }))) rader.push(rad(null, e));
  });
  return { asOf: nu, enheter: rader };
}
