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

/**
 * Apparna som Fjärrhjälp lägger in efter ett kryss per enhet. Samtal är telefonappen i launcherns design (gk-launcher, telefon/, Niklas 2027-01-01: "telefonen
 * tänker jag ska vara frivillig"): samma väg som Savidden, med egna val, försök och version. Ronnys platta får ingen av dem.
 * falt = fältet på enheten i svaret till Mobilkontroll, och i svaret till Fjärrhjälp heter den som nyckeln här. forval = kryssad innan någon har valt.
 */
var HJALP_INLAGDA_ = {
  savidden: { paket: SAVIDDEN_APP_, namn: 'Savidden', fil: 'Savidden-', mapp: 'app/', hjalp: SAVIDDEN_HJALP_, val: 'SAVIDDEN_VAL', ut: 'SAVIDDEN_UT', cache: 'sv', falt: 'appen', forval: function () { return false; } },
  // "du kan lägga in den automatiskt på min mobil" (Niklas 2027-01-01). Alla andra enheter är urkryssade.
  telefon: { paket: 'se.grutek.telefon', namn: 'Samtal', fil: 'Samtal-', mapp: 'telefon/', hjalp: 27, val: 'TELEFON_VAL', ut: 'TELEFON_UT', cache: 'te', falt: 'telefon', forval: niklasMobil_ }
};
function niklasMobil_(p) { return /^niklas (telefon|mobil)$/i.test(String(p.name || '').trim()) && !p.sekundar; }

/**
 * Prioriterad Beta (Niklas 2027-01-01): "När ADB är påslaget på telefonen kan appen tryckas in automatiskt direkt den är klar, då behöver den inte vänta på
 * skärm av". En ruta per enhet i kortet Enheter, ikryssad från början på Niklas mobil och platta. Verkar bara medan enheten står på Beta och ADB är på.
 * req.adb är sant bara när någon medvetet har slagit på ADB, aldrig vid Fjärrhjälps egna korta arbeten. PRIO_VAL: { launcherns enhets-id: true | false }.
 */
function prioVald_(val, p) { return val[p.id] === undefined ? niklasMobil_(p) || /^(niklas (surf)?platta|surfplatta \(niklas\))$/i.test(String(p.name || '').trim()) && !p.sekundar : val[p.id] === true; }
function prioDirekt_(e, req, las) {
  if (req.adb !== true || e.grupp !== 'vara') return false;
  var modell = String(e.modell || '').trim().toLowerCase(), val = las('PRIO_VAL', {});
  try {
    var lika = modell ? hjalpByggen_().enheter.filter(function (p) { return p.m === modell; }) : [];
    return lika.length > 0 && lika.every(function (p) { return p.beta && prioVald_(val, { id: p.id, name: p.namn }); });
  } catch (x) { return false; }   // launcherns backend svarar inte: då väntar det på släckt skärm som vanligt
}
function prioSatt_(device, pa) {
  var mobil = mobilHook_('mobil').mobil, finns = {};
  (mobil.phones || []).forEach(function (p) { if (!p.sekundar) finns[p.id] = true; });
  if (!Object.prototype.hasOwnProperty.call(finns, device)) throw httpError_(404, 'Enheten finns inte kvar');
  hjalpAndra_('PRIO_VAL', {}, function (v) {
    Object.keys(v).forEach(function (id) { if (!finns[id]) delete v[id]; });
    v[device] = pa === true;
  });
  return mobil;
}
function inlagdApp_(vilken) {
  vilken = vilken || 'savidden';
  if (!Object.prototype.hasOwnProperty.call(HJALP_INLAGDA_, vilken)) throw httpError_(400, 'Okänd app');
  return HJALP_INLAGDA_[vilken];
}
/** Ska appen finnas på enheten? val = det sparade, p = enheten ur launcherns lista. */
function inlagdVald_(a, val, p) { return val[p.id] === undefined ? a.forval(p) : val[p.id] === true; }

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
  var enheter = hjalpLas_('HJALP_ENHETER', {});
  Object.keys(HJALP_INLAGDA_).forEach(function (vilken) {
    var a = HJALP_INLAGDA_[vilken], val = hjalpLas_(a.val, {}), ut = hjalpLas_(a.ut, {});
    (mobil.phones || []).forEach(function (p) {
      p[a.falt] = inlagdVald_(a, val, p);
      var id = p[a.falt] && saviddenHjalp_(p, enheter)[0], u = id && ut[id];
      if (u && u.k) p[a.falt + 'Ut'] = { k: u.k, n: u.n, t: u.t || 0 };
    });
  });
  var prio = hjalpLas_('PRIO_VAL', {});
  (mobil.phones || []).forEach(function (p) { if (!p.sekundar) p.prio = prioVald_(prio, p); });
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
function saviddenNu_(device, vilken) {
  var a = inlagdApp_(vilken), mobil = mobilHook_('mobil').mobil, p = (mobil.phones || []).filter(function (x) { return x.id === device; })[0], cache = CacheService.getScriptCache();
  if (!p) throw httpError_(404, 'Enheten finns inte kvar');
  if (!inlagdVald_(a, hjalpLas_(a.val, {}), p)) throw httpError_(400, 'Kryssa först i att appen ska finnas på enheten');
  var ids = saviddenHjalp_(p, hjalpLas_('HJALP_ENHETER', {}));
  if (!ids.length) throw httpError_(400, 'Fjärrhjälp är inte igång på enheten');
  hjalpAndra_(a.ut, {}, function (u) { ids.forEach(function (id) { if (u[id]) u[id].n = 0; }); });
  cache.removeAll(ids.map(function (id) { return a.cache + ':p:' + id; }).concat(a.cache + ':ny'));
  ids.forEach(function (id) { cache.put(a.cache + ':nu:' + id, '1', 900); });
  return mobil;
}

/** Ägarens kryss i Mobilkontroll. Ett nytt val ger nya försök, även på en enhet där appen har tagits bort för hand. */
function saviddenSatt_(device, pa, vilken) {
  var a = inlagdApp_(vilken);
  device = String(device || '');
  if (!/^[\w-]{1,64}$/.test(device)) throw httpError_(400, 'Okänd enhet');
  var mobil = mobilHook_('mobil').mobil, finns = {};
  (mobil.phones || []).forEach(function (p) { finns[p.id] = true; });
  if (!finns[device]) throw httpError_(404, 'Enheten finns inte kvar');
  hjalpAndra_(a.val, {}, function (v) {
    Object.keys(v).forEach(function (id) { if (!finns[id]) delete v[id]; });
    v[device] = pa === true;
  });
  if (pa === true) PropertiesService.getScriptProperties().deleteProperty(a.ut);
  CacheService.getScriptCache().remove('hj:gv');   // enheternas förval läses om
  return mobil;
}

/**
 * Avinstallera, installera om och återställ (Niklas 2027-01-01: "logga alla inställningar, men installera utan inställningar, när det fungerar kan man
 * pröva att återställa inställningarna igen"). Ägaren trycker i Mobilkontroll, Fjärrhjälp från 1.28 gör det (Om.java) och svarar hur det gick.
 * Samtals inställningar sparas bara på telefonen. Hubben minns bara vad som hänt, APP_OM: { fjärrhjälpens id: { app: { d: launcherns enhets-id, gor, utan,
 * n: trycket, ut: när enheten fick det, svar: när den svarade, ok, text, sparat: en kopia finns på telefonen, vila } } }.
 * vila = Samtal är nyss inlagd helt ren: listorna i hubben lämnas inte till den telefonen förrän Niklas har återställt eller valt att behålla den ren.
 */
var APPOM_HJALP_ = 28, APPOM_KOPIA_ = 24, APPOM_MS_ = 900000;   // APPOM_KOPIA_ = första Samtal som kan lämna ut sina inställningar

function appomBe_(device, vilken, gor, utan) {
  var a = inlagdApp_(vilken), mobil = mobilHook_('mobil').mobil, p = (mobil.phones || []).filter(function (x) { return x.id === device; })[0], enheter = hjalpLas_('HJALP_ENHETER', {});
  if (!p) throw httpError_(404, 'Enheten finns inte kvar');
  if (['bort', 'om', 'ater', 'behall'].indexOf(gor) < 0) throw httpError_(400, 'Okänd åtgärd');
  if (p.sekundar) throw httpError_(400, 'Gör det från ägarens konto på enheten');
  var ids = saviddenHjalp_(p, enheter), id = ids[0];
  if (!id) throw httpError_(400, 'Fjärrhjälp är inte igång på enheten');
  if (ids.length > 1) throw httpError_(400, 'Flera enheter av samma modell har Fjärrhjälp');
  var kand = enheter[id].kand || {}, fore = (hjalpLas_('APP_OM', {})[id] || {})[vilken] || {};
  if (gor === 'behall') {
    hjalpAndra_('APP_OM', {}, function (o) { if (o[id] && o[id][vilken]) { o[id][vilken].vila = 0; o[id][vilken].sparat = 0; } });
    return mobil;
  }
  if (!(kand[HJALP_APP_] >= APPOM_HJALP_)) throw httpError_(400, 'Fjärrhjälp 1.' + APPOM_HJALP_ + ' behövs på enheten');
  if (fore.n && !fore.svar && Date.now() - fore.n < (fore.ut ? 300000 : 0)) throw httpError_(400, 'Något är redan på väg till enheten');
  if (gor === 'om') {
    if (!inlagdVald_(a, hjalpLas_(a.val, {}), p)) throw httpError_(400, 'Kryssa först i att appen ska finnas på enheten');
    if (vilken === 'telefon' && !utan && kand[a.paket] && !(kand[a.paket] >= APPOM_KOPIA_)) throw httpError_(400, 'Samtal 1.' + APPOM_KOPIA_ + ' behövs på telefonen för att inställningarna ska gå att spara');
    if (!saviddenVersion_(a)) throw httpError_(502, 'Den senaste versionen går inte att hämta just nu');
  }
  if (gor === 'ater' && !fore.sparat) throw httpError_(400, 'Det finns inga sparade inställningar');
  if (gor === 'bort') mobil = saviddenSatt_(device, false, vilken);
  hjalpAndra_('APP_OM', {}, function (o) {
    Object.keys(o).forEach(function (k) { if (!enheter[k]) delete o[k]; });
    (o[id] = o[id] || {})[vilken] = { d: device, gor: gor, utan: utan ? 1 : 0, n: Math.max(Date.now(), (fore.n || 0) + 1), vila: fore.vila || 0, sparat: fore.sparat || 0 };
  });
  fbVack_(id, true);
  return mobil;
}

/** Det Fjärrhjälp ska göra nu, eller null. Skickas en gång, även med skärmen tänd. */
function appomUt_(id, e, req, las, nu) {
  var rader = las('APP_OM', {})[id];
  if (!rader || e.grupp !== 'vara' || !(Number((req.appar || {})[HJALP_APP_]) >= APPOM_HJALP_) || !req.wifi || !req.behorig) return null;
  var vilken = Object.keys(rader).filter(function (k) { return HJALP_INLAGDA_[k] && rader[k].n && !rader[k].ut && nu - rader[k].n < APPOM_MS_; })[0];
  if (!vilken) return null;
  var a = HJALP_INLAGDA_[vilken], r = rader[vilken], v = r.gor === 'om' ? saviddenVersion_(a) : null;
  if (r.gor === 'om' && !v) return null;
  var ren = r.gor === 'om' && vilken === 'telefon';
  hjalpAndra_('APP_OM', {}, function (o) { var x = (o[id] || {})[vilken]; if (x && x.n === r.n) { x.ut = nu; x.forut = x.vila; if (ren) x.vila = 1; } });
  // Går den nya inte in efter avinstallationen ska den vanliga vägen försöka igen, i stället för att tro att någon tog bort appen för hand
  if (r.gor === 'om') hjalpAndra_(a.ut, {}, function (u) { u[id] = { k: v.kod, n: 0, i: 0, t: 0 }; });
  if (ren) samvRensa_(r.d);
  logJob_('fjärrhjälp', 'OK', a.namn + ': ' + { bort: 'avinstalleras', om: 'installeras om', ater: 'inställningarna återställs' }[r.gor] + ' på ' + id);
  var ut = { app: vilken, gor: r.gor, n: r.n, utan: !!r.utan };
  return v ? Object.assign(ut, { url: v.url, sha256: v.sha256 }) : ut;
}

/** Svaret följer med i varje fråga, så bara det första räknas. */
function appomSvar_(id, s, las, nu) {
  var r = s && typeof s === 'object' && Object.prototype.hasOwnProperty.call(HJALP_INLAGDA_, s.app) && (las('APP_OM', {})[id] || {})[s.app];
  if (!r || r.n !== Number(s.n) || r.svar) return;
  hjalpAndra_('APP_OM', {}, function (o) {
    var x = (o[id] || {})[s.app];
    if (!x || x.n !== r.n || x.svar) return;
    x.svar = nu; x.ok = s.ok === true ? 1 : 0; x.text = hjalpText_(s.text, 200); x.sparat = s.sparat === true && !(x.gor === 'ater' && x.ok) ? 1 : 0;
    if (x.gor === 'om' && s.borta !== true) x.vila = x.forut || 0;   // appen rördes aldrig
    if (x.ok && x.gor !== 'om') x.vila = 0;
  });
}

/** Ligger Samtal helt ren på telefonen just nu? device = launcherns id. */
function appomVila_(device) {
  var o = hjalpLas_('APP_OM', {});
  return Object.keys(o).some(function (id) { var r = o[id].telefon; return r && r.d === device && !!r.vila; });
}

/** farsk = någon väntar på nästa version: fråga om efter två minuter i stället för tio, och förbi Pages eget lager. */
function saviddenVersion_(a, farsk) {
  a = a || HJALP_INLAGDA_.savidden;
  var cache = CacheService.getScriptCache(), text = cacheText_(a.cache + ':ny');
  if (farsk) { if (cache.get(a.cache + ':nf')) farsk = false; else { cache.put(a.cache + ':nf', '1', 120); text = null; } }
  if (text === null) {
    text = '';
    var bast = null;
    [SAVIDDEN_SIDA_, SAVIDDEN_REPO_].forEach(function (bas) {
      bas = bas.replace(/app\/$/, a.mapp);
      try {
        var r = UrlFetchApp.fetch(bas + 'version.json' + (farsk ? '?t=' + Date.now() : ''), { muteHttpExceptions: true });
        var v = r.getResponseCode() === 200 ? JSON.parse(r.getContentText()) : {};
        if (v.kod > (bast ? bast.kod : 0) && /^[0-9a-f]{64}$/.test(v.sha256)) bast = { kod: Number(v.kod), sha256: v.sha256, url: bas + a.fil + Number(v.kod) + '.apk' };
      } catch (x) { /* den andra adressen, eller nytt försök om tio minuter */ }
    });
    if (bast) text = JSON.stringify(bast);
    cache.put(a.cache + ':ny', text, 600);
    delaText_(a.cache + ':ny', text);
  }
  try { var ny = JSON.parse(text); return ny.kod > 0 && ny.url ? ny : null; } catch (x) { return null; }
}

/**
 * Det Fjärrhjälp ska installera nu, eller null. Skärmen ska vara släckt, utom efter Uppdatera nu och med Prioriterad Beta. Enheten säger inte om det gick, det syns först på
 * versionen den har nästa gång. Tre försök görs med tio minuter emellan, sedan ett var sjätte timme: en enhet som används mycket hann förr
 * göra slut på försöken och fick aldrig versionen (Niklas telefon 2026-12-27).
 */
function hjalpSavidden_(id, e, req, las, vilken) {
  var a = inlagdApp_(vilken), appar = req.appar || {}, har = Number(appar[a.paket]) || 0;
  if (e.grupp !== 'vara' || !(Number(appar[HJALP_APP_]) >= a.hjalp) || !req.wifi || !req.behorig) return null;
  var adb = prioDirekt_(e, req, las), direkt = adb || !!cacheText_(a.cache + ':nu:' + id);
  if (!direkt && (req.skarm !== false || !(req.laddar || Number(req.batteri) >= 30))) return null;
  var cache = CacheService.getScriptCache(), rad = las(a.ut, {})[id] || {};
  if (har && !rad.i) hjalpAndra_(a.ut, {}, function (u) { u[id] = { k: rad.k || 0, n: rad.n || 0, i: 1, t: rad.t || 0 }; });
  if (!har && rad.i) return null;   // borttagen för hand på enheten: kommer inte tillbaka förrän krysset sätts igen
  var v = saviddenVersion_(a, adb);
  if (!v || har >= v.kod || rad.k === v.kod && rad.n >= 3 && Date.now() - (rad.t || 0) < 6 * 3600000 || cacheText_(a.cache + ':p:' + id)) return null;
  try {
    var modell = String(e.modell || '').trim().toLowerCase(), val = las(a.val, {});
    var lika = hjalpByggen_().enheter.filter(function (p) { return p.m === modell; });
    if (!lika.length || !lika.every(function (p) { return p.id && inlagdVald_(a, val, { id: p.id, name: p.namn }); })) return null;
    cache.put(a.cache + ':p:' + id, '1', 600);
    if (direkt) cache.remove(a.cache + ':nu:' + id);
    hjalpAndra_(a.ut, {}, function (u) { u[id] = { k: v.kod, n: rad.k === v.kod ? rad.n + 1 : 1, i: har ? 1 : 0, t: Date.now() }; });
    logJob_('fjärrhjälp', 'OK', a.namn + ' 1.' + v.kod + ' till ' + id + (direkt ? ' direkt' : ''));
    return { direkt: direkt, kod: v.kod, url: v.url, sha256: v.sha256 };
  } catch (x) {
    if (!cache.get(a.cache + ':f')) { cache.put(a.cache + ':f', '1', 3600); logJob_('fjärrhjälp', 'FEL', a.namn + ': ' + x.message); }
    return null;
  }
}
