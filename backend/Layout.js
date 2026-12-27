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
  if (!objekt(l) || l.v !== 1 || [1, 2, 4, 6].indexOf(l.kol) < 0) throw httpError_(400, 'Layouten gick inte att läsa');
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
