/**
 * Temat följer kontot (Niklas 2026-12-30): byter man tema på en enhet byter man på alla sina, launchern, hubben och Savidden-appen.
 * Niklas och Jessi har varsitt val och ser aldrig varandras. Bara teman som finns överallt kan delas. Enheterna byter ingenting
 * förrän någon har valt ett tema själv, och varje enhet kan ställas utanför (det valet ligger på enheten).
 *
 * data/delat/tema.json: { v, niklas: { t: temat, n: nummer som höjs när personens tema byts }, f: de fem färgerna i Dynamisk 2.0+, om de är
 * ändrade någon gång }, jessi: samma }. En kopia ligger i Script
 * Property TEMA_VAL, så att "me" och "sync" kan tala om temat utan att röra Drive.
 */
var TEMA_DELADE_ = Object.freeze(['grafit', 'skiffer', 'jessi', 'jessi2', 'dyn2']);

/** Personens val: { vem, t, n }, n = 0 innan något valts. null för den som varken är Niklas eller Jessi. */
function temaUt_(o, vem) {
  if (!vem) return null;
  var val = o && o[vem];
  var ut = { vem: vem, t: val ? val.t : null, n: val ? Number(val.n) || 0 : 0 };
  if (val && val.f) ut.f = val.f;
  return ut;
}
/** Fem färger "#RRGGBB", annars null. */
function temaFarger_(f) {
  return Array.isArray(f) && f.length === 5 && f.every(function (x) { return typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x); })
    ? f.map(function (x) { return x.toUpperCase(); }) : null;
}
/** Till "me" och "sync". */
function temaFor_(session) { return temaUt_(hjalpLas_('TEMA_VAL', {}), lappVem_(session)); }

function temaSatt_(vem, tema, enhet, farger) {
  if (TEMA_DELADE_.indexOf(tema) < 0) throw httpError_(400, 'Temat finns inte på alla enheter');
  return delatAndra_('tema', enhet, function (o) {
    var f = tema === 'dyn2' ? temaFarger_(farger) : null, har = o[vem] && o[vem].f || null;
    if (o[vem] && o[vem].t === tema && (!f || String(f) === String(har))) return false;
    o[vem] = { t: tema, n: (o[vem] ? Number(o[vem].n) || 0 : 0) + 1 };
    if (f || har) o[vem].f = f || har;   // färgerna finns kvar när man byter till ett annat tema
    PropertiesService.getScriptProperties().setProperty('TEMA_VAL', JSON.stringify({ niklas: o.niklas, jessi: o.jessi }));
  }, true);
}

/** Action "tema" från launchern. params: { enhet, vem: 'niklas' | 'jessi', gor: 'las' | 'satt', tema, farger }. Svarar med ämnets nummer och personens val. */
function feedTema_(params, enhet) {
  params = params && typeof params === 'object' ? params : {};
  var vem = String(params.vem || ''), gor = String(params.gor || 'las'), o;
  if (LAPP_VEM_.indexOf(vem) < 0) throw httpError_(400, 'Okänd person');
  if (gor === 'las') o = delatLas_('tema');
  else if (gor === 'satt') o = temaSatt_(vem, String(params.tema || ''), delatEnhetId_(params, enhet), params.farger);
  else throw httpError_(400, 'Okänd åtgärd');
  return { v: Number(o.v) || 0, val: temaUt_(o, vem) };
}

/** Action "hubbTema" från hubben och Savidden-appen. Vem det gäller kommer ur inloggningen, aldrig ur anropet. */
function apiHubbTema_(params, session) {
  var vem = lappVem_(session);
  if (!vem || String(params.gor || 'las') !== 'satt') return temaFor_(session);
  return temaUt_(temaSatt_(vem, String(params.tema || ''), '', params.farger), vem);
}
