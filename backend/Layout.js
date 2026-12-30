/**
 * Hubbens layout (Niklas 2026-12-27): vilka kort som syns, plats, storlek, staplar och visning på alla flikar.
 *  - Var och en kan spara sin egen: data/layout/min-<användare>.json.
 *  - Ägaren kan skicka ut sin som standard till alla: data/layout/standard.json. Webben (web/layout.js) byter till den en gång
 *    per webbläsare, sedan gäller var och ens egna ändringar tills nästa utskick. Det senaste utskicket går att ångra.
 *
 * standard.json: { raknare, nu: { lv, tid, layout } | null, fore: samma | null, angra: true när senaste utskicket går att ångra }.
 * lv är utskickets nummer, 0 = inget. Det ligger också i Script Property LAYOUT_LV, så att "me" och "sync" kan tala om det
 * utan att röra Drive. Textstorlek och tema ingår aldrig, de är personliga.
 */
var LAYOUT_MAX_ = 200000;

function layoutLv_() { return Number(prop_('LAYOUT_LV')) || 0; }

function layoutFil_(namn) {
  var it = dataFolder_('layout').getFilesByName(namn + '.json');
  return it.hasNext() ? it.next() : null;
}
function layoutSkriv_(namn, obj) {
  var text = JSON.stringify(obj), f = layoutFil_(namn);
  if (f) f.setContent(text); else dataFolder_('layout').createFile(namn + '.json', text, 'application/json');
}
function layoutStandard_() {
  var s = driveJson_(layoutFil_('standard'));
  return { raknare: s.raknare || 0, nu: s.nu || null, fore: s.fore || null, angra: !!s.angra };
}

/** Bara det webben använder släpps igenom: { v, kol, val: { flik: {} }, plats: { "flik[:version]": {} } }. */
function layoutKolla_(l) {
  function objekt(o) { return !!o && typeof o === 'object' && !Array.isArray(o); }
  function del(o, re) {
    if (!objekt(o)) throw httpError_(400, 'Layouten gick inte att läsa');
    Object.keys(o).forEach(function (k) { if (!re.test(k) || !objekt(o[k])) throw httpError_(400, 'Layouten gick inte att läsa'); });
    return o;
  }
  if (!objekt(l) || l.v !== 1 || [1, 2, 4, 6, 8, 10, 12, 14, 16].indexOf(l.kol) < 0) throw httpError_(400, 'Layouten gick inte att läsa');
  var ut = { v: 1, kol: l.kol, val: del(l.val, /^[a-z]{2,20}$/), plats: del(l.plats, /^[a-z]{2,20}(:\d{1,3})?$/) };
  if (JSON.stringify(ut).length > LAYOUT_MAX_) throw httpError_(413, 'Layouten är för stor');
  return ut;
}

/** params.gor: las (standarden), lage (när något sparats), min, spara, skickaUt och angra. De två sista bara för ägaren. */
function apiLayout_(params, session) {
  var gor = String(params.gor || ''), min = 'min-' + session.user;
  if (gor === 'las') {
    var std = layoutStandard_().nu;
    return { lv: std ? std.lv : 0, layout: std ? std.layout : null };
  }
  if (/^app/.test(gor)) return apiAppLayout_(gor, params, session);
  if (gor === 'min') return { layout: driveJson_(layoutFil_(min)).layout || null };
  if (gor === 'lage') return layoutLage_(layoutStandard_(), driveJson_(layoutFil_(min)));
  if (gor === 'skickaUt' || gor === 'angra') requireOwner_(session);
  else if (gor !== 'spara') throw httpError_(400, 'Okänd åtgärd');

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var s = layoutStandard_(), egen;
    if (gor === 'angra') {
      if (!s.angra) throw httpError_(409, 'Det finns inget utskick att ångra');
      s.nu = s.fore; s.fore = null; s.angra = false;
    } else {
      egen = { tid: new Date().toISOString(), layout: layoutKolla_(params.layout) };
      layoutSkriv_(min, egen);
      if (gor === 'spara') return layoutLage_(s, egen);
      s.raknare++;
      s.fore = s.nu; s.angra = true;
      s.nu = { lv: s.raknare, tid: egen.tid, layout: egen.layout };
    }
    layoutSkriv_('standard', s);
    PropertiesService.getScriptProperties().setProperty('LAYOUT_LV', String(s.nu ? s.nu.lv : 0));
    logJob_('layout', 'ÄNDRING', session.user + (gor === 'angra' ? ': ångrade senaste utskicket' : ': skickade ut layout ' + s.raknare + ' till alla'));
    return layoutLage_(s, egen || driveJson_(layoutFil_(min)));
  } finally { lock.releaseLock(); }
}

function layoutLage_(s, egen) {
  return { lv: s.nu ? s.nu.lv : 0, utskickad: s.nu ? s.nu.tid : null, sparad: egen && egen.tid || null, kanAngra: s.angra };
}

/* ---------- Androidappen Savidden (Niklas 2026-12-29) ---------- */
/*
 * Appens baslayout, skild från webbens: korten på alla flikar och appens egna val (raden längst ner, startsida, logga och maskiner).
 * Ägaren ställer i ordning den i förhandsvisningen under Mobilkontroll, Savidden-appen (web/saviddensida.js).
 *  - appSkicka: alla telefoner byter till den en gång, sedan gäller var och ens egna ändringar. Den blir också standard för nya installationer.
 *  - appNy: bara nya installationer får den. Telefoner som redan har appen rörs inte.
 * data/layout/appen.json: { raknare, nu: { lv, tid, layout } | null, ny: { tid, layout } | null, fore: { nu, ny } | null }. lv ligger också i APP_LAYOUT_LV.
 */
var APP_FLIKAR_ = ['el', 'smart', 'kameror', 'recept', 'jessi', 'ekonomi', 'launcher'];

function appLayoutLv_() { return Number(prop_('APP_LAYOUT_LV')) || 0; }

function appKolla_(a) {
  function fel() { throw httpError_(400, 'Appens inställningar gick inte att läsa'); }
  if (!a || typeof a !== 'object' || !Array.isArray(a.rad) || !Array.isArray(a.maskiner)) fel();
  if (!a.rad.length || a.rad.length > 4 || a.rad.some(function (f, i) { return APP_FLIKAR_.indexOf(f) < 0 || a.rad.indexOf(f) !== i; })) fel();
  if (a.start !== 'now' && APP_FLIKAR_.indexOf(a.start) < 0) fel();
  if (a.maskiner.length > 8) fel();
  return {
    start: a.start, rad: a.rad, logga: a.logga !== false,
    maskiner: a.maskiner.map(function (m) {
      var namn = String(m && m[0] || '').trim().slice(0, 24), kwh = Number(m && m[1]), tim = Number(m && m[2]);
      if (!namn || !(kwh > 0 && kwh <= 200) || !(tim >= 0.25 && tim <= 24)) throw httpError_(400, 'Varje maskin behöver ett namn, högst 200 kWh och mellan en kvart och 24 timmar');
      return [namn, kwh, tim];
    })
  };
}

function apiAppLayout_(gor, params, session) {
  function las() { var s = driveJson_(layoutFil_('appen')); return { raknare: s.raknare || 0, nu: s.nu || null, ny: s.ny || null, fore: s.fore || null }; }
  if (gor === 'appLas') {
    var har = las();
    return { lv: har.nu ? har.nu.lv : 0, layout: har.nu ? har.nu.layout : null, ny: har.ny ? har.ny.layout : null };
  }
  requireOwner_(session);
  if (gor === 'appLage') return appLage_(las());
  if (['appSkicka', 'appNy', 'appAngra'].indexOf(gor) < 0) throw httpError_(400, 'Okänd åtgärd');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var s = las();
    if (gor === 'appAngra') {
      if (!s.fore) throw httpError_(409, 'Det finns inget utskick att ångra');
      s.nu = s.fore.nu; s.ny = s.fore.ny; s.fore = null;
    } else {
      var l = layoutKolla_(params.layout), tid = new Date().toISOString();
      l.app = appKolla_(params.layout.app);
      if (gor === 'appSkicka') {
        s.raknare++;
        s.fore = { nu: s.nu, ny: s.ny };
        s.nu = { lv: s.raknare, tid: tid, layout: l };
      }
      s.ny = { tid: tid, layout: l };
    }
    layoutSkriv_('appen', s);
    PropertiesService.getScriptProperties().setProperty('APP_LAYOUT_LV', String(s.nu ? s.nu.lv : 0));
    logJob_('layout', 'ÄNDRING', session.user + (gor === 'appAngra' ? ': ångrade senaste utskicket till appen' : gor === 'appNy' ? ': ny standard för nya installationer av appen' : ': skickade ut appens layout ' + s.raknare + ' till alla'));
    return appLage_(s);
  } finally { lock.releaseLock(); }
}

/** Till sidan Savidden-appen. brand: hur många telefoner som har brandlarmet på, per användare. */
function appLage_(s) {
  var alla = brandTelefoner_(), per = {};
  Object.keys(alla).forEach(function (id) { per[alla[id].u] = (per[alla[id].u] || 0) + 1; });
  return {
    lv: s.nu ? s.nu.lv : 0, utskickad: s.nu ? s.nu.tid : null, standard: s.ny ? s.ny.tid : null, kanAngra: !!s.fore,
    brand: { klart: !!brandKonfig_(), telefoner: per, senast: Number(cacheText_('brand:last')) || 0, antal: Number(cacheText_('brand:antal')) || 0 }
  };
}
