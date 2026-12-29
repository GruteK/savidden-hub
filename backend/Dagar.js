/**
 * Födelsedagar och egna högtidsdagar till utskrifterna på sidan Jessis grejer (Niklas 2026-12-29, web/jessi.js).
 * Repot är öppet: namn och datum får bara ligga i data/delat/dagar.json i Drive (Delat.js), aldrig i koden, i loggen eller i ett felmeddelande.
 *
 * { v, dagar: [{ id, namn, man, d, ar: födelseår eller första året, eller null, motiv: bara högtidsdagar, av: den som lade in den, egen: true = delas inte }] }
 * En egen dag lämnar aldrig hubben till någon annan än av (Niklas 2026-12-29). Dagar utan av är från tiden före delningen: de är delade, och den som
 * slutar dela en sådan tar över den. En egen dag som är någon annans behandlas som om den inte finns.
 */
var DAGAR_MAX_ = 60, DAGAR_MOTIV_ = ['hjarta', 'ringar', 'stjarnor', 'ljus'];   // samma som MOTIV i web/bujo.js

/** Action "hubbDagar", alla inloggade. params: { gor: 'las' | 'ny' | 'dela' | 'bort', id, namn, man, d, ar, motiv, dela }. Svarar alltid med de dagar den inloggade får se. */
function apiHubbDagar_(params, session) {
  var gor = String(params.gor || 'las'), vem = String(session.user || ''), fn;
  if (!vem) throw httpError_(401, 'Logga in');
  function syns(x) { return dagSyns_(x, vem); }
  if (gor === 'las') return dagarUt_(delatLas_('dagar'), vem);
  var id = String(params.id || '');
  if (!/^[0-9a-f]{16}$/.test(id)) throw httpError_(400, 'Ogiltig dag');
  if (gor === 'ny') {
    var man = Number(params.man), d = Number(params.d), ar = params.ar ? Number(params.ar) : null, nu = new Date().getFullYear();
    var namn = String(params.namn || '').replace(/[\u0000-\u001f\u007f<>]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
    if (!namn || namn.length > 30) throw httpError_(400, 'Skriv ett namn med högst 30 tecken');
    var motiv = params.motiv ? String(params.motiv) : null;
    if (motiv && DAGAR_MOTIV_.indexOf(motiv) < 0) throw httpError_(400, 'Okänt motiv');
    if (!(man >= 1 && man <= 12 && man % 1 === 0 && d >= 1 && d % 1 === 0 && d <= new Date(2028, man, 0).getDate())) throw httpError_(400, 'Datumet finns inte');
    if (ar !== null && !(ar % 1 === 0 && ar >= 1900 && ar <= nu + (motiv ? 20 : 0)))   // en högtidsdag får ligga framåt
      throw httpError_(400, 'Året stämmer inte');
    fn = function (l) {
      if (l.some(function (x) { return x.id === id; })) return false;   // samma skickad en gång till
      if (l.filter(syns).length >= DAGAR_MAX_) throw httpError_(400, 'Det finns för många dagar. Ta bort någon först');
      var ny = { id: id, namn: namn, man: man, d: d, ar: ar, av: vem };
      if (params.dela === false) ny.egen = true;   // saknas valet kommer det från en äldre sida, där alla dagar delades
      if (motiv) ny.motiv = motiv;
      l.push(ny);
    };
  } else if (gor === 'dela') {
    if (typeof params.dela !== 'boolean') throw httpError_(400, 'Okänt val');
    fn = function (l) {
      var x = l.filter(function (q) { return q.id === id && syns(q); })[0];
      if (!x) throw httpError_(404, 'Dagen finns inte längre');
      if (x.av && x.av !== vem) throw httpError_(403, 'Bara den som lade in dagen kan ändra delningen');
      if (!x.egen === params.dela) return false;
      if (params.dela) delete x.egen; else { x.egen = true; x.av = vem; }
    };
  } else if (gor === 'bort') {
    fn = function (l) {
      for (var i = l.length - 1; i >= 0; i--) if (l[i].id === id && syns(l[i])) { l.splice(i, 1); return true; }
      return false;
    };
  } else throw httpError_(400, 'Okänd åtgärd');
  return dagarUt_(delatAndra_('dagar', '', function (o) { return fn(o.dagar = o.dagar || []); }, true), vem);
}
function dagSyns_(x, vem) { return !x.egen || x.av === vem; }
/** hogtid och dela: webben visar formulären först när backend kan ta emot det. min = får ändra delningen. Användarnamnet i av skickas aldrig ut. */
function dagarUt_(o, vem) {
  return { hogtid: true, dela: true, dagar: (o.dagar || []).filter(function (x) { return dagSyns_(x, vem); }).sort(function (a, b) { return a.man - b.man || a.d - b.d; }).map(function (x) {
    var y = { id: x.id, namn: x.namn, man: x.man, d: x.d, ar: x.ar, delad: !x.egen, min: !x.av || x.av === vem };
    if (x.motiv) y.motiv = x.motiv;
    return y;
  }) };
}
