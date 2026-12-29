/**
 * Födelsedagar till utskrifterna på sidan Jessis grejer (Niklas 2026-12-29, web/jessi.js).
 * Repot är öppet: namn och datum får bara ligga i data/delat/dagar.json i Drive (Delat.js), aldrig i koden, i loggen eller i ett felmeddelande.
 *
 * { v, dagar: [{ id, namn, man, d, ar: födelseår eller null }] }
 */
var DAGAR_MAX_ = 60;

/** Action "hubbDagar", alla inloggade. params: { gor: 'las' | 'ny' | 'bort', id, namn, man, d, ar }. Svarar alltid med alla dagar. */
function apiHubbDagar_(params) {
  var gor = String(params.gor || 'las'), fn;
  if (gor === 'las') return dagarUt_(delatLas_('dagar'));
  var id = String(params.id || '');
  if (!/^[0-9a-f]{16}$/.test(id)) throw httpError_(400, 'Ogiltig dag');
  if (gor === 'ny') {
    var man = Number(params.man), d = Number(params.d), ar = params.ar ? Number(params.ar) : null, nu = new Date().getFullYear();
    var namn = String(params.namn || '').replace(/[\u0000-\u001f\u007f<>]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
    if (!namn || namn.length > 30) throw httpError_(400, 'Skriv ett namn med högst 30 tecken');
    if (!(man >= 1 && man <= 12 && man % 1 === 0 && d >= 1 && d % 1 === 0 && d <= new Date(2028, man, 0).getDate())) throw httpError_(400, 'Datumet finns inte');
    if (ar !== null && !(ar % 1 === 0 && ar >= 1900 && ar <= nu)) throw httpError_(400, 'Födelseåret stämmer inte');
    fn = function (l) {
      if (l.some(function (x) { return x.id === id; })) return false;   // samma skickad en gång till
      if (l.length >= DAGAR_MAX_) throw httpError_(400, 'Det finns för många födelsedagar. Ta bort någon först');
      l.push({ id: id, namn: namn, man: man, d: d, ar: ar });
    };
  } else if (gor === 'bort') {
    fn = function (l) {
      for (var i = l.length - 1; i >= 0; i--) if (l[i].id === id) { l.splice(i, 1); return true; }
      return false;
    };
  } else throw httpError_(400, 'Okänd åtgärd');
  return dagarUt_(delatAndra_('dagar', '', function (o) { return fn(o.dagar = o.dagar || []); }, true));
}
function dagarUt_(o) { return { dagar: (o.dagar || []).slice().sort(function (a, b) { return a.man - b.man || a.d - b.d; }) }; }
