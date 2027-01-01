/**
 * Elen till kaninerna och frysarna (Niklas 2027-01-01): "varna om båda kamerorna är utslagna, då är troligen även frys och alla el till
 * kaninerna utslagna". Löser jordfelsbrytaren ut efter växelriktaren märks det inte i solcellsanläggningen, den går som vanligt. Bara läsning.
 *
 * Kollen följer med varje färsk enhetslista från Smart Life (nedisDevices_), alltså varje minut när brandlarmet är på i någon telefon, annars var
 * femte. Den kostar inga egna anrop till Smart Life. Växelriktarens effekt ut är det andra tecknet och avgör vad varningen säger:
 *   strom     effekten ut har rasat mot det vanliga: troligen jordfelsbrytaren                        (allvarligt, efter 3 minuter)
 *   oklart    effekten går inte att läsa eller säger inget                                            (allvarligt, efter 3 minuter)
 *   natverk   effekten är som vanligt: troligen wifi eller kamerorna själva                           (varning, efter 15 minuter)
 *   hemma     alla andra enheter i Smart Life är också borta: internet eller strömmen hemma           (varning, efter 15 minuter)
 * Varningen släpper när en av kamerorna har svarat i två läsningar. Når hubben inte Smart Life alls blir det inget larm, bara läget okänt.
 *
 * Det vanliga är det låga värdet för varje timme (kompressorerna går av och till) de senaste två dygnen: ELVAKT_TIMMAR_.
 * REGEL: ligger inte bland hubbens larm (Alerts.js), de syns hos alla. Syns i Dagen där man valt det, och som notis hos ägaren (Brand.js, fältet el).
 * Script Property ELVAKT_LAGE: { bort: { kamera: { n, t } }, antal, ater, lage, logg, ut: [ms, W], tim: [[timme, lägsta W]] }.
 */
var ELVAKT_KAMEROR_ = [/gurk/i, /cookie/i];
var ELVAKT_VANTA_MS_ = 3 * 60000, ELVAKT_VANTA_LUGN_MS_ = 15 * 60000, ELVAKT_FORSOK_MS_ = 3600000, ELVAKT_OKANT_MS_ = 3600000;
var ELVAKT_TIMMAR_ = 48, ELVAKT_LOGG_ = 10;

function elvaktLage_() { return brandLas_('ELVAKT_LAGE'); }

/* ---------- Bedömningen (ren räkning, utan anrop) ---------- */

/** Växelriktarens vanliga lägsta effekt ut före tiden t, eller null när det finns för lite att gå på. */
function elvaktVanligt_(s, t) {
  var fore = Math.floor((t - 15 * 60000) / 3600000);
  var w = (s.tim || []).filter(function (x) { return x[0] < fore; }).map(function (x) { return x[1]; }).sort(function (a, b) { return a - b; });
  return w.length < 6 ? null : w[Math.floor(w.length / 4)];
}

/** ut = [ms, W] eller null. hemma = alla andra enheter är också borta. Ger { typ, w, vanligt }. */
function elvaktTyp_(s, ut, hemma, sedan) {
  var v = elvaktVanligt_(s, sedan), w = ut && ut[0] >= sedan ? ut[1] : null, typ = 'oklart';
  if (w !== null && v !== null && v >= 20) typ = w < 0.4 * v ? 'strom' : 'natverk';
  else if (w !== null && v === null) typ = w <= 10 ? 'strom' : w >= 50 ? 'natverk' : 'oklart';
  if (typ !== 'strom' && hemma) typ = 'hemma';
  return { typ: typ, w: w, vanligt: v };
}
function elvaktBad_(typ) { return typ === 'strom' || typ === 'oklart'; }

/** En läsning av kamerorna: [{ id, n, on }]. Ändrar s och ger händelsen { start } eller { slut }, annars null. */
function elvaktSteg_(s, kameror, ut, hemma, nu) {
  var bort = {}, L = s.lage;
  kameror.forEach(function (k) { if (!k.on) bort[k.id] = (s.bort || {})[k.id] || { n: k.n, t: nu }; });
  s.bort = bort;
  if (Object.keys(bort).length < kameror.length) {
    delete s.antal;
    if (!L) return null;
    if (!s.ater) { s.ater = nu; return null; }
    if (nu - s.ater < 50000) return null;
    var klar = { typ: L.typ, sedan: L.sedan, slut: s.ater };
    s.logg = [klar].concat(s.logg || []).slice(0, ELVAKT_LOGG_);
    s.lage = null; delete s.ater;
    return { slut: klar, ok: L.ok || [] };
  }
  delete s.ater;
  var tider = kameror.map(function (k) { return bort[k.id].t; }), sedan = Math.max.apply(null, tider);
  var b = elvaktTyp_(s, ut, hemma, sedan);
  if (!L) {
    s.antal = Math.min(99, (s.antal || 0) + 1);
    if (s.antal < 2 || nu - sedan < (elvaktBad_(b.typ) ? ELVAKT_VANTA_MS_ : ELVAKT_VANTA_LUGN_MS_)) return null;
    delete s.antal;
    s.lage = { typ: b.typ, w: b.w, vanligt: b.vanligt, sedan: sedan, t: nu, ok: [] };
    // Försvann den ena långt tidigare kan den vara trasig, och då säger "båda" mindre
    var forst = Math.min.apply(null, tider);
    if (sedan - forst > 30 * 60000) s.lage.forst = kameror.filter(function (k) { return bort[k.id].t === forst; }).map(function (k) { return { n: k.n, t: forst }; })[0];
    return { start: s.lage };
  }
  if (b.typ === 'oklart' || b.typ === L.typ) return null;   // utan ny kunskap står det gamla kvar
  var varre = b.typ === 'strom';
  L.typ = b.typ; L.w = b.w; L.vanligt = b.vanligt;
  if (!varre) return null;
  L.t = nu; L.ok = [];                                       // nu är det allvar: notisen går ut igen
  return { start: L };
}

function elvaktRubrik_(typ) { return elvaktBad_(typ) ? 'Elen till kaninerna och frysarna kan vara borta' : 'Båda kaninkamerorna är borta'; }
function elvaktText_(L) {
  var w = L.w === null || L.w === undefined ? '' : String(Math.round(L.w)) + ' W', v = L.vanligt ? ', mot omkring ' + Math.round(L.vanligt) + ' W annars' : '';
  var t = L.typ === 'strom' ? 'Båda kamerorna är borta och växelriktaren lämnar bara ' + w + v + '. Jordfelsbrytaren kan ha löst ut. Titta till frysarna och frostvakten.'
    : L.typ === 'natverk' ? 'Växelriktaren lämnar ' + w + ' som vanligt, så det är troligen wifi eller kamerorna själva. Titta till frysarna om de inte kommer tillbaka.'
    : L.typ === 'hemma' ? 'Alla andra enheter i Smart Life är också borta, så det är troligen internet eller strömmen hemma.'
    : 'Båda kamerorna är borta. Det går inte att se på växelriktaren om det är elen, så titta till frysarna och frostvakten.';
  return t + (L.forst ? ' ' + L.forst.n + ' har varit borta sedan ' + fmtTime_(L.forst.t) + '.' : '');
}

/* ---------- Kollen ---------- */

/** Växelriktarens effekt ut ur VRM: [ms, W] eller null. Uppgifterna är sparade en minut (vrmDiagnostics_). */
function elvaktEffekt_() {
  var r = vrmDiagnostics_().filter(function (x) { return x.service === 'vebus' && x.path === '/Ac/Out/L1/P'; })[0];
  return !r || !r.ts || r.raw === null || r.raw === '' || isNaN(Number(r.raw)) ? null : [r.ts * 1000, Math.round(Number(r.raw))];
}

/** Var femte minut, från refreshNow_ (inga fler anrop till VRM): vad som är vanligt, så länge kamerorna är igång. */
function elvaktProv_() {
  var ut = elvaktEffekt_();
  if (!ut) return;
  brandAndra_('ELVAKT_LAGE', function (s) {
    if (s.ut && ut[0] <= s.ut[0]) return;
    s.ut = ut;
    if (s.lage || s.antal) return;
    var h = Math.floor(ut[0] / 3600000), tim = (s.tim || []).filter(function (x) { return x[0] > h - ELVAKT_TIMMAR_; }), sist = tim[tim.length - 1];
    if (sist && sist[0] === h) sist[1] = Math.min(sist[1], ut[1]); else tim.push([h, ut[1]]);
    s.tim = tim;
  });
}

/** Ropas med varje färsk enhetslista. Får aldrig stoppa den som hämtade listan. */
function elvaktKolla_(enheter) {
  try { elvaktKollaNu_(enheter); } catch (e) { console.error('Elvakten: ' + e.message); }
}

function elvaktKollaNu_(enheter) {
  var kam = ELVAKT_KAMEROR_.map(function (re) { return enheter.filter(function (d) { return d.camera && re.test(d.name); })[0]; });
  if (!kam.every(Boolean)) return;
  var nu = Date.now(), s = elvaktLage_(), borta = kam.filter(function (d) { return !d.online; }).length, alla = borta === kam.length;
  CacheService.getScriptCache().put('elvakt:last', String(nu), 21600);
  if (!borta && !s.lage && !s.antal && !Object.keys(s.bort || {}).length) return;   // det vanliga: inget att göra

  var ut = s.ut || null, andra = enheter.filter(function (d) { return kam.indexOf(d) === -1; });
  // Innan det blir ett larm läses effekten färsk. Därefter räcker provet var femte minut.
  if (alla && !s.lage) { try { ut = elvaktEffekt_() || ut; } catch (e) { /* utan VRM blir läget oklart */ } }
  var hemma = andra.length >= 3 && !andra.some(function (d) { return d.online; });
  var kameror = kam.map(function (d) { return { id: d.id, n: d.name, on: d.online }; });
  var h = null;
  s = brandAndra_('ELVAKT_LAGE', function (x) { h = elvaktSteg_(x, kameror, ut, hemma, nu); return x; });
  if (h && h.start) logJob_('elvakt', 'LARM', elvaktRubrik_(h.start.typ) + '. ' + elvaktText_(h.start));
  if (h && h.slut) {
    logJob_('elvakt', 'OK', 'kamerorna svarar igen, borta ' + fmtTime_(h.slut.sedan) + ' till ' + fmtTime_(h.slut.slut));
    elvaktSkicka_(h.ok, { typ: 'elover', id: 'elvakt', rubrik: 'Kaninkamerorna är igång igen', namn: 'De var borta från ' + fmtTime_(h.slut.sedan) + ' till ' + fmtTime_(h.slut.slut) + '.', t: nu });
  }
  // Nya försök i en timme till den telefon som inte fått notisen
  var L = s.lage;
  if (!L || nu - L.t > ELVAKT_FORSOK_MS_) return;
  var gick = elvaktSkicka_(null, elvaktNotis_(L), L.ok);
  if (gick.length) brandAndra_('ELVAKT_LAGE', function (x) { if (x.lage && x.lage.t === L.t) x.lage.ok = (x.lage.ok || []).concat(gick); });
}

function elvaktNotis_(L) { return { typ: 'el', id: 'elvakt', rubrik: elvaktRubrik_(L.typ), namn: elvaktText_(L), t: L.t }; }

/** Till ägarens telefoner med valet på. bara = de här telefonerna (null = alla), utom = de som redan fått den. Ger dem som Google tog emot. */
function elvaktSkicka_(bara, data, utom) {
  var alla = brandTelefoner_(), agare = hubOwner_();
  var till = Object.keys(alla).filter(function (id) { return alla[id].el && alla[id].u === agare && (!bara || bara.indexOf(id) !== -1) && (utom || []).indexOf(id) === -1; });
  var gick = brandSkicka_(till.map(function (id) { return { tel: id, data: data }; }), alla);
  return till.filter(function (id, i) { return gick[i]; });
}

/* ---------- Läget ---------- */

/** Feedens del elvakt, bara till den som frågar efter den (kategorin Kaninernas el i Dagen). okant = sedan när kamerorna inte gått att kolla. */
function feedElvakt_() {
  var s = elvaktLage_(), L = s.lage, f = (s.logg || [])[0], last = Number(cacheText_('elvakt:last')) || 0, nu = Date.now();
  return {
    okant: nu - last > ELVAKT_OKANT_MS_,
    lage: L ? { typ: L.typ, niva: elvaktBad_(L.typ) ? 'bad' : 'warn', rubrik: elvaktRubrik_(L.typ), text: elvaktText_(L), sedan: L.sedan } : null,
    forra: f ? { typ: f.typ, sedan: f.sedan, slut: f.slut } : null,
    w: s.ut ? s.ut[1] : null, t: s.ut ? s.ut[0] : null, vanligt: elvaktVanligt_(s, nu)
  };
}
