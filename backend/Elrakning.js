/**
 * Vad elräkningen blir (Niklas 2026-12-27): elen från Tibber plus elnätet från Vattenfall.
 *
 * Nätavgiften finns inte i Tibbers API. Den räknas ur de räkningar som betalats, de ligger i ekonomin (EkoData.js).
 * Räkningen betalas månaden efter: det som dras mellan den 16:e och den 15:e gäller månaden före.
 * Bara summan per månad används, inget annat ur ekonomin lämnar den här filen.
 */

/* Det som varje kWh kostar hos elnätet: Vattenfalls enkeltariff och energiskatten, med moms. Räkningen i botten är den
 * senast betalda, så det här gäller bara skillnaden i förbrukning mellan månaderna. */
var ELNAT_KR_KWH_ = 0.9;
var EL_RAKNINGAR_NYCKEL_ = 'elrakningar1';

/** Månaden som en betalning gäller: "2026-12-26" → "2026-11", "2026-03-01" → "2026-01". */
function elRakningManad_(datum) {
  var d = new Date(datum + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - 15);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 15)).toISOString().slice(0, 7);
}

/** Betalda räkningar per månad ur transaktionerna: { "2026-11": { el, nat } } i kronor. */
function elRakningarUr_(trans) {
  var ut = {};
  trans.personer.reduce(function (a, p) { return a.concat(p.rader); }, []).concat(trans.gemensam || []).forEach(function (r) {
    var slag = /^\W*vattenfall/i.test(r[1]) ? 'nat' : /^\W*tibber/i.test(r[1]) ? 'el' : '';
    if (!slag || !(r[5] < 0) || r[10]) return;
    var m = elRakningManad_(r[0]), o = ut[m] || (ut[m] = {});
    o[slag] = (o[slag] || 0) - r[5];
  });
  return ut;
}

/** Sparas en timme. Tomt när ekonomin inte svarar, och då försöker nästa anrop igen. */
function elRakningar_() {
  try {
    var hit = cacheText_(EL_RAKNINGAR_NYCKEL_);
    if (hit) return JSON.parse(hit);
    var ut = elRakningarUr_(ekoTransaktioner_({}));
    CacheService.getScriptCache().put(EL_RAKNINGAR_NYCKEL_, JSON.stringify(ut), 3600);
    return ut;
  } catch (e) { return {}; }
}

function elManadFore_(ym) { return new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 2, 15)).toISOString().slice(0, 7); }
function elDagar_(ym) { return new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate(); }

/** Månadens förbrukning och kostnad ur dagsdatan. Saknas högst hälften av dagarna räknas de som en snittdag, annars null. */
function elManadUrDagar_(ym, part) {
  var rader = ((part && part.rows) || []).filter(function (r) { return r.kwh != null && r.cost != null; }), dagar = elDagar_(ym);
  if (rader.length * 2 < dagar) return null;
  var s = function (k) { return rader.reduce(function (a, r) { return a + Number(r[k]); }, 0) / rader.length * dagar; };
  return { kwh: s('kwh'), kr: s('cost') };
}

/**
 * Räkningen för månaden. p = feedPrognos_, rakningar = elRakningar_(), las(ym) = månadens dagsdata.
 * nat är null när ingen betald nätavgift hittas, då är summan bara elen.
 */
function elRakning_(p, rakningar, las) {
  if (p.prognosKr === null) return null;
  var senast = Object.keys(rakningar).filter(function (m) { return rakningar[m].nat && m < p.manad; }).sort().pop();
  // Äldre än ett halvår säger för lite om i dag
  if (senast) for (var g = p.manad, i = 0; i < 6 && g !== senast; i++) g = elManadFore_(g);
  if (senast && g !== senast) senast = null;
  var bas = senast ? elManadUrDagar_(senast, las(senast)) : null;
  var nat = function (kwh) {
    if (!senast) return null;
    return Math.max(0, rakningar[senast].nat + (bas && kwh != null ? (kwh - bas.kwh) * ELNAT_KR_KWH_ : 0));
  };
  /** En tidigare månad: betald räkning om båda finns, annars räknad ur dagarna. */
  var tidigare = function (ym) {
    var r = rakningar[ym] || {};
    if (r.el && (r.nat || !senast)) return { manad: ym, kr: Math.round(r.el + (senast ? r.nat : 0)), betald: true };
    var d = elManadUrDagar_(ym, las(ym));
    if (!d) return null;
    return { manad: ym, kr: Math.round(d.kr + (senast ? r.nat || nat(d.kwh) : 0)), betald: false };
  };
  var natKr = nat(p.prognosKwh), hittills = p.hittillsKr + (natKr || 0) * p.helaDagar / p.dagar;
  return {
    kr: Math.round(p.prognosKr + (natKr || 0)), elKr: p.prognosKr, natKr: natKr === null ? null : Math.round(natKr),
    hittillsKr: Math.round(hittills),
    forra: tidigare(elManadFore_(p.manad)),
    ifjol: tidigare((+p.manad.slice(0, 4) - 1) + p.manad.slice(4))
  };
}

/** Prognosen med räkningen, för kortet på Översikt (apiOversikt_). Alla inloggade i hubben ser ekonomin. */
function elRakningOversikt_() {
  var idag = Utilities.formatDate(new Date(), 'Europe/Stockholm', 'yyyy-MM-dd');
  var p = feedPrognos_(idag, readPart_('daily/' + idag.slice(0, 7)) || { rows: [] }, true);
  return { manad: p.manad, dagar: p.dagar, dagarGatt: p.dagarGatt, helaDagar: p.helaDagar, prognosKwh: p.prognosKwh, rakning: p.rakning };
}
