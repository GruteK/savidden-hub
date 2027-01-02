/**
 * Gemensam inköpslista (Niklas 2026-12-29): widgeten Inköpslista i GK Launcher på telefonerna och plattan, action "inkop".
 * Hubbens sida Inköpslista och knapparna i recepten (web/inkop.js) går samma väg med inloggningen i stället för enhetens nyckel.
 * Alla enheter där delen är vald i Mobilkontroll delar samma lista. Den sparas och skickas runt av Delat.js (data/delat/inkop.json).
 *
 * Enheten skickar vilken version den har (v) och sina ändringar i den ordning de gjordes (andra). Är inget nytt blir svaret bara
 * { notModified: true }, så att den kan fråga ofta. Ändringarna tål att skickas igen: enheten gör det när svaret kom bort på vägen.
 *   { gor: 'ny', id, t }     lägg till. Ett id som redan funnits läggs aldrig till igen. r: 1 = ur ett recept ("2 dl grädde"),
 *                            då räknas den inte till det som köps ofta.
 *   { gor: 'klar', id }      bocka av
 *   { gor: 'angra', id }     tillbaka i listan
 *   { gor: 'bort', id }      ta bort utan att räkna den som köpt, även en som redan är avbockad
 *   Ordningen i butiken har egna ändringar, se InkopOrdning.js.
 *   { gor: 'glom', t }       ta bort ur förslagen (felskrivet), tills den skrivs eller köps igen
 *
 * inkop.json: { v, poster: [{ id, t, s: tillagd, k: avbockad eller 0, b: borttagen, r: ur ett recept }], vanor: [[namn, antal, senast]],
 * skrivet: [namn] }. skrivet = allt som skrivits in, senast först, till förslagen medan man skriver på hubbens sida.
 * Avbockade och borttagna ligger kvar i två veckor, så att en enhet som varit utan nät inte väcker dem igen.
 */
var INKOP_MAX_ = 300, INKOP_VANOR_ = 80, INKOP_SKRIVET_ = 300, INKOP_KVAR_MS_ = 14 * 86400000;

/** Ett nytt objekt saknar listorna. Listor från före skrivet får med det som finns i dem. */
function inkopHel_(d) {
  d.poster = d.poster || []; d.vanor = d.vanor || [];
  if (!d.skrivet) {
    d.skrivet = [];
    d.vanor.map(function (v) { return v[0]; }).concat(d.poster.filter(function (p) { return !p.r; }).map(function (p) { return p.t; }))
      .forEach(function (t) { inkopSkrivet_(d, t); });
  }
  return d;
}
function inkopUtan_(l, t) { t = t.toLowerCase(); return l.filter(function (x) { return x.toLowerCase() !== t; }); }
function inkopSkrivet_(d, t) { d.skrivet = [t].concat(inkopUtan_(d.skrivet, t)).slice(0, INKOP_SKRIVET_); }

function inkopText_(v) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, 80);
}

/** Gör ändringarna i d. Svarar om något blev annorlunda. */
function inkopAndra_(d, andra, nu) {
  var per = {}, nytt = false;
  d.poster.forEach(function (p) { per['#' + p.id] = p; });
  andra.forEach(function (a) {
    var id = String(a && a.id || ''), p = per['#' + id];
    if (a && a.gor === 'glom') {
      var bort = inkopText_(a.t), fore = d.vanor.length + d.skrivet.length;
      d.vanor = d.vanor.filter(function (v) { return v[0].toLowerCase() !== bort.toLowerCase(); });
      d.skrivet = inkopUtan_(d.skrivet, bort);
      if (d.vanor.length + d.skrivet.length !== fore) nytt = true;
      return;
    }
    var ordning = inkopOrdna_(d, a);
    if (ordning !== null) { nytt = nytt || ordning; return; }
    if (!/^[\w-]{8,40}$/.test(id)) return;
    if (a.gor === 'ny') {
      var t = inkopText_(a.t);
      // Full lista: posten hoppas över i stället för att stoppa resten av enhetens ändringar.
      if (p || !t || d.poster.filter(function (x) { return !x.k && !x.b; }).length >= INKOP_MAX_) return;
      p = per['#' + id] = { id: id, t: t, s: nu, k: 0 };
      if (a.r) p.r = 1; else inkopSkrivet_(d, t);
      d.poster.push(p);
    } else if (a.gor === 'klar' && p && !p.k && !p.b) {
      p.k = nu;
      if (!p.r) inkopVana_(d, p.t, 1, nu);
    } else if (a.gor === 'angra' && p && (p.k || p.b)) {
      if (p.k && !p.r) inkopVana_(d, p.t, -1, nu);
      p.k = 0; delete p.b;
    } else if (a.gor === 'bort' && p && !p.b) {
      if (p.k && !p.r) inkopVana_(d, p.t, -1, nu);
      p.k = 0; p.b = nu;
    } else return;
    nytt = true;
  });
  if (nytt) d.poster = d.poster.filter(function (p) { return !(p.k || p.b) || nu - Math.max(p.k || 0, p.b || 0) < INKOP_KVAR_MS_; });
  return nytt;
}

/** Hur ofta något köps, till förslagen. Stor eller liten bokstav spelar ingen roll. */
function inkopVana_(d, t, steg, nu) {
  var k = t.toLowerCase(), rad = d.vanor.filter(function (v) { return v[0].toLowerCase() === k; })[0];
  if (!rad && steg > 0) d.vanor.push(rad = [t, 0, nu]);
  if (!rad) return;
  rad[1] += steg; rad[2] = nu;
  d.vanor = d.vanor.filter(function (v) { return v[1] > 0; }).sort(function (a, b) { return b[1] - a[1] || b[2] - a[2]; }).slice(0, INKOP_VANOR_);
}

/** Det enheten får: listan i butikens ordning (InkopOrdning.js), det som bockats av senaste dygnet (för Ångra) och det som köps oftast. */
function inkopSvar_(d, nu) {
  var ordnad = inkopSorterad_(d, d.poster.filter(function (p) { return !p.k && !p.b; }));
  return {
    v: d.v,
    lista: ordnad.lista, avd: ordnad.avd, butiker: ordnad.butiker, butik: ordnad.butik,
    klara: d.poster.filter(function (p) { return p.k && !p.b && nu - p.k < 86400000; }).sort(function (a, b) { return b.k - a.k; }).slice(0, 20)
      .map(function (p) { return { id: p.id, t: p.t }; }),
    vanliga: d.vanor.slice(0, 40).map(function (v) { return v[0]; }),
    tidigare: d.skrivet
  };
}

/** enhet: id för den som frågar, så att bara de andra väcks. En ändring ger ingen notis, så pushen är lugn. */
function feedInkop_(params, enhet) {
  params = params && typeof params === 'object' ? params : {};
  var andra = Array.isArray(params.andra) ? params.andra.slice(0, 100) : [], nu = Date.now();
  var d = inkopHel_(andra.length ? delatAndra_('inkop', enhet, function (o) { return inkopAndra_(inkopHel_(o), andra, nu); }, true) : delatLas_('inkop'));
  return Number(params.v) === d.v && d.v ? { notModified: true, v: d.v } : inkopSvar_(d, nu);
}
