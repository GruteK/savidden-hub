/**
 * Androidappen Savidden (app/, Niklas 2026-12-27). Två saker: det appens notiser behöver, och att lägga in appen på våra enheter via Fjärrhjälp.
 *
 * Appen har bara en version, ingen Stabil och Beta, och Fjärrhjälp sköter alla uppdateringar (Niklas 2026-12-27). Valet görs per enhet i Mobilkontroll,
 * i en egen ruta, och är urkryssat tills ägaren kryssar i det, även på ägarens egna enheter (Niklas samma dag). Ronnys platta får den aldrig: den saknas i launcherns lista, och gruppen kontrolleras här.
 * SAVIDDEN_VAL: { launcherns enhets-id: true | false }. SAVIDDEN_UT: { fjärrhjälpens id: { k: version, n: försök, i: har haft appen, t: senaste försöket } }.
 * Knappen Uppdatera nu i Mobilkontroll (sv:nu:<id>, i en kvart) lägger in den direkt, även med skärmen tänd.
 */
var SAVIDDEN_APP_ = 'se.grutek.savidden', SAVIDDEN_SIDA_ = 'https://grutek.github.io/savidden-hub/app/';
// Samma filer direkt ur repot, när GitHub Pages står still (Niklas 2026-12-30). Appens signatur kontrolleras på enheten som vanligt.
var SAVIDDEN_REPO_ = 'https://raw.githubusercontent.com/GruteK/savidden-hub/main/web/app/';
var SAVIDDEN_HJALP_ = 20;   // första Fjärrhjälp som kan lägga in appen på en enhet som saknar den

/** Larm och elpriser till appens notiser och ruta. Alla inloggade ser båda på Översikt. Ägaren får även Ronnys olästa felrapporter. */
function apiAppnotis_(session) {
  var p = readPart_('prices') || {};
  function dag(l) { return (l || []).map(function (s) { return { t: s.t, p: s.p }; }); }
  var ut = { larm: activeAlerts_(), priser: { today: dag(p.today), tomorrow: dag(p.tomorrow) } };
  if (session.user === hubOwner_()) {
    try { ut.rapporter = saviddenRapporter_(); } catch (x) { /* listan utelämnas: appen låter då sina notiser vara */ }
  }
  return ut;
}

/** Olästa rapporter från Ronnys sida (Felrapport.js). Filen i Drive läses bara när det finns någon. */
function saviddenRapporter_() {
  if (!rapportLage_().nya) return [];
  return rapportVy_().filter(function (r) { return !r.last; }).map(function (r) {
    return { id: r.id, beta: !!r.beta, text: (r.val || r.text || 'Utan beskrivning').slice(0, 200) };
  });
}

/** Lägger valet på varje enhet i svaret till Mobilkontroll. */
function saviddenMarkera_(mobil) {
  var val = hjalpLas_('SAVIDDEN_VAL', {});
  var ut = hjalpLas_('SAVIDDEN_UT', {}), enheter = hjalpLas_('HJALP_ENHETER', {});
  (mobil.phones || []).forEach(function (p) {
    p.appen = val[p.id] === true;
    var id = p.appen && saviddenHjalp_(p, enheter)[0], u = id && ut[id];
    if (u && u.k) p.appenUt = { k: u.k, n: u.n, t: u.t || 0 };
  });
  return kanalMarkera_(mobil);
}

/** Fjärrhjälpens id för en av launcherns enheter, som bara har modellen gemensamt. */
function saviddenHjalp_(p, enheter) {
  var modell = String(p.model || '').trim().toLowerCase();
  return !modell ? [] : Object.keys(enheter).filter(function (id) {
    var e = enheter[id];
    return e.status === 'godkand' && e.grupp === 'vara' && !e.av && String(e.modell || '').trim().toLowerCase() === modell;
  });
}

/** Knappen Uppdatera nu: enheten får den senaste versionen nästa gång den frågar, även med skärmen tänd, och försöken räknas om. */
function saviddenNu_(device) {
  var mobil = mobilHook_('mobil').mobil, p = (mobil.phones || []).filter(function (x) { return x.id === device; })[0], cache = CacheService.getScriptCache();
  if (!p) throw httpError_(404, 'Enheten finns inte kvar');
  if (hjalpLas_('SAVIDDEN_VAL', {})[p.id] !== true) throw httpError_(400, 'Kryssa först i att appen ska finnas på enheten');
  var ids = saviddenHjalp_(p, hjalpLas_('HJALP_ENHETER', {}));
  if (!ids.length) throw httpError_(400, 'Fjärrhjälp är inte igång på enheten');
  hjalpAndra_('SAVIDDEN_UT', {}, function (u) { ids.forEach(function (id) { if (u[id]) u[id].n = 0; }); });
  cache.removeAll(ids.map(function (id) { return 'sv:p:' + id; }).concat('sv:ny'));
  ids.forEach(function (id) { cache.put('sv:nu:' + id, '1', 900); });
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
  var cache = CacheService.getScriptCache(), text = cacheText_('sv:ny');
  if (text === null) {
    text = '';
    var bast = null;
    [SAVIDDEN_SIDA_, SAVIDDEN_REPO_].forEach(function (bas) {
      try {
        var r = UrlFetchApp.fetch(bas + 'version.json', { muteHttpExceptions: true });
        var v = r.getResponseCode() === 200 ? JSON.parse(r.getContentText()) : {};
        if (v.kod > (bast ? bast.kod : 0) && /^[0-9a-f]{64}$/.test(v.sha256)) bast = { kod: Number(v.kod), sha256: v.sha256, url: bas + 'Savidden-' + Number(v.kod) + '.apk' };
      } catch (x) { /* den andra adressen, eller nytt försök om tio minuter */ }
    });
    if (bast) text = JSON.stringify(bast);
    cache.put('sv:ny', text, 600);
    delaText_('sv:ny', text);
  }
  try { var ny = JSON.parse(text); return ny.kod > 0 && ny.url ? ny : null; } catch (x) { return null; }
}

/**
 * Det Fjärrhjälp ska installera nu, eller null. Skärmen ska vara släckt, utom efter Uppdatera nu. Enheten säger inte om det gick, det syns först på
 * versionen den har nästa gång. Tre försök görs med tio minuter emellan, sedan ett var sjätte timme: en enhet som används mycket hann förr
 * göra slut på försöken och fick aldrig versionen (Niklas telefon 2026-12-27).
 */
function hjalpSavidden_(id, e, req, las) {
  var appar = req.appar || {}, har = Number(appar[SAVIDDEN_APP_]) || 0;
  if (e.grupp !== 'vara' || !(Number(appar[HJALP_APP_]) >= SAVIDDEN_HJALP_) || !req.wifi || !req.behorig) return null;
  var direkt = !!cacheText_('sv:nu:' + id);
  if (!direkt && (req.skarm !== false || !(req.laddar || Number(req.batteri) >= 30))) return null;
  var cache = CacheService.getScriptCache(), rad = las('SAVIDDEN_UT', {})[id] || {};
  if (har && !rad.i) hjalpAndra_('SAVIDDEN_UT', {}, function (u) { u[id] = { k: rad.k || 0, n: rad.n || 0, i: 1, t: rad.t || 0 }; });
  if (!har && rad.i) return null;   // borttagen för hand på enheten: kommer inte tillbaka förrän krysset sätts igen
  var v = saviddenVersion_();
  if (!v || har >= v.kod || rad.k === v.kod && rad.n >= 3 && Date.now() - (rad.t || 0) < 6 * 3600000 || cacheText_('sv:p:' + id)) return null;
  try {
    var modell = String(e.modell || '').trim().toLowerCase(), val = las('SAVIDDEN_VAL', {});
    var lika = hjalpByggen_().enheter.filter(function (p) { return p.m === modell; });
    if (!lika.length || !lika.every(function (p) { return p.id && val[p.id] === true; })) return null;
    cache.put('sv:p:' + id, '1', 600);
    if (direkt) cache.remove('sv:nu:' + id);
    hjalpAndra_('SAVIDDEN_UT', {}, function (u) { u[id] = { k: v.kod, n: rad.k === v.kod ? rad.n + 1 : 1, i: har ? 1 : 0, t: Date.now() }; });
    logJob_('fjärrhjälp', 'OK', 'Savidden 1.' + v.kod + ' till ' + id + (direkt ? ' direkt' : ''));
    return { direkt: direkt, kod: v.kod, url: v.url, sha256: v.sha256 };
  } catch (x) {
    if (!cache.get('sv:f')) { cache.put('sv:f', '1', 3600); logJob_('fjärrhjälp', 'FEL', 'Savidden: ' + x.message); }
    return null;
  }
}
