/**
 * Androidappen Savidden (app/, Niklas 2026-12-27). Två saker: det appens notiser behöver, och att lägga in appen på våra enheter via Fjärrhjälp.
 *
 * Appen har bara en version, ingen Stabil och Beta, och Fjärrhjälp sköter alla uppdateringar (Niklas 2026-12-27). Valet görs per enhet i Mobilkontroll,
 * under Synkas från hubben. Utan val läggs den in på enheter där launchern står på Beta, och en enhet som redan har appen hålls uppdaterad. Ronnys platta får den aldrig: den saknas i launcherns lista, och gruppen kontrolleras här.
 * SAVIDDEN_VAL: { launcherns enhets-id: true | false }. SAVIDDEN_UT: { fjärrhjälpens id: { k: version, n: försök, i: har haft appen } }.
 */
var SAVIDDEN_APP_ = 'se.grutek.savidden', SAVIDDEN_SIDA_ = 'https://grutek.github.io/savidden-hub/app/';
var SAVIDDEN_HJALP_ = 20;   // första Fjärrhjälp som kan lägga in appen på en enhet som saknar den

/** Larm och elpriser till appens notiser och ruta. Alla inloggade ser båda på Översikt. */
function apiAppnotis_() {
  var p = readPart_('prices') || {};
  function dag(l) { return (l || []).map(function (s) { return { t: s.t, p: s.p }; }); }
  return { larm: activeAlerts_(), priser: { today: dag(p.today), tomorrow: dag(p.tomorrow) } };
}

/** null = inget val gjort. Samma förval finns i appRad i web/mobil.js. */
function saviddenVal_(val, enhetsId) { return typeof val[enhetsId] === 'boolean' ? val[enhetsId] : null; }

/** Lägger valet på varje enhet i svaret till Mobilkontroll. */
function saviddenMarkera_(mobil) {
  var val = hjalpLas_('SAVIDDEN_VAL', {});
  (mobil.phones || []).forEach(function (p) { p.appen = saviddenVal_(val, p.id); });
  return mobil;
}

/** Ägarens kryss i Mobilkontroll. Ett nytt val ger nya försök, även på en enhet där appen har tagits bort för hand. */
function saviddenSatt_(device, pa) {
  device = String(device || '');
  if (!/^[\w-]{1,64}$/.test(device)) throw httpError_(400, 'Okänd enhet');
  var mobil = mobilHook_('mobil').mobil, finns = {};
  (mobil.phones || []).forEach(function (p) { finns[p.id] = true; });
  if (!finns[device]) throw httpError_(404, 'Enheten finns inte kvar');
  hjalpAndra_('SAVIDDEN_VAL', {}, function (v) {
    Object.keys(v).forEach(function (id) { if (!finns[id]) delete v[id]; });
    v[device] = pa === true;
  });
  if (pa === true) PropertiesService.getScriptProperties().deleteProperty('SAVIDDEN_UT');
  return mobil;
}

function saviddenVersion_() {
  var cache = CacheService.getScriptCache(), text = cache.get('sv:ny');
  if (text === null) {
    text = '';
    try {
      var r = UrlFetchApp.fetch(SAVIDDEN_SIDA_ + 'version.json', { muteHttpExceptions: true });
      if (r.getResponseCode() === 200) text = r.getContentText();
    } catch (x) { /* nytt försök om tio minuter */ }
    cache.put('sv:ny', text, 600);
  }
  try { var v = JSON.parse(text); return v.kod > 0 && /^[0-9a-f]{64}$/.test(v.sha256) ? { kod: Number(v.kod), sha256: v.sha256 } : null; } catch (x) { return null; }
}

/** Det Fjärrhjälp ska installera nu, eller null. Skärmen ska vara släckt, och högst tre försök görs per version. */
function hjalpSavidden_(id, e, req, las) {
  var appar = req.appar || {}, har = Number(appar[SAVIDDEN_APP_]) || 0;
  if (e.grupp !== 'vara' || !(Number(appar[HJALP_APP_]) >= SAVIDDEN_HJALP_) || req.skarm !== false || !req.wifi || !req.behorig || !(req.laddar || Number(req.batteri) >= 30)) return null;
  var cache = CacheService.getScriptCache(), rad = las('SAVIDDEN_UT', {})[id] || {};
  if (har && !rad.i) hjalpAndra_('SAVIDDEN_UT', {}, function (u) { u[id] = { k: rad.k || 0, n: rad.n || 0, i: 1 }; });
  if (!har && rad.i) return null;   // borttagen för hand på enheten: kommer inte tillbaka förrän krysset sätts igen
  var v = saviddenVersion_();
  if (!v || har >= v.kod || rad.k === v.kod && rad.n >= 3 || cache.get('sv:p:' + id)) return null;
  try {
    var modell = String(e.modell || '').trim().toLowerCase(), val = las('SAVIDDEN_VAL', {});
    var lika = hjalpByggen_().enheter.filter(function (p) { return p.m === modell; });
    if (!lika.length || !lika.every(function (p) { var v1 = saviddenVal_(val, p.id); return p.id && (v1 === null ? p.beta || har > 0 : v1); })) return null;
    cache.put('sv:p:' + id, '1', 600);
    hjalpAndra_('SAVIDDEN_UT', {}, function (u) { u[id] = { k: v.kod, n: rad.k === v.kod ? rad.n + 1 : 1, i: har ? 1 : 0 }; });
    logJob_('fjärrhjälp', 'OK', 'Savidden 1.' + v.kod + ' till ' + id);
    return { kod: v.kod, url: SAVIDDEN_SIDA_ + 'Savidden-' + v.kod + '.apk', sha256: v.sha256 };
  } catch (x) {
    if (!cache.get('sv:f')) { cache.put('sv:f', '1', 3600); logJob_('fjärrhjälp', 'FEL', 'Savidden: ' + x.message); }
    return null;
  }
}
