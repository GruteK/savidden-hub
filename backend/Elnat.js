/**
 * Elen in från nätet (Niklas 2027-01-01: "varning för när inkommande el från nätet är svajigt eller orimligt lågt").
 * Mäts av växelriktaren där nätet går in i solcellsinstallationen: spänning (VRM-koden IV1) och frekvens (IF1). Bara läsning.
 *
 * Ett prov tas var femte minut, tillsammans med det vanliga nu-läget (refreshNow_ i Import.js). Ett läge börjar först när två prov i rad
 * avviker och släpper när tre prov i rad är bra, så att en enstaka blinkning varken larmar eller stör. Reglerna:
 *   borta    under 50 V                                                                      (allvarligt)
 *   lag      under 210 V, allvarligt under 207 V. Släpper över 212 V
 *   hog      över 250 V, allvarligt över 253 V. Släpper under 248 V
 *   hz       frekvensen utanför 49,5 till 50,5 Hz
 *   svajig   minst 15 V mellan högsta och lägsta på en halvtimme, med minst tre hopp på 8 V eller mer (en enda dipp är två hopp)
 * 207 och 253 V är elkvalitetsreglernas gränser (230 V plus minus 10 procent). Normalt här är 214 till 230 V (mätt i december 2026).
 *
 * REGEL: det här ligger med flit INTE bland hubbens larm (Alerts.js, feedens alerts). De syns hos alla, och elnätet ska bara synas där man valt det.
 * Script Property ELNAT_LAGE: { prov: [[ms, V, Hz]], lage, bra, logg }.
 */
var ELNAT_DAGAR_ = Object.freeze({ 1: '15mins', 7: '15mins', 30: 'hours' });
var ELNAT_GRANS_ = Object.freeze({ borta: 50, lagst: 207, lag: 210, lagSlapp: 212, hogSlapp: 248, hog: 250, hogst: 253, hzLag: 49.5, hzHog: 50.5, svaj: 15, hopp: 8, antal: 3 });
var ELNAT_FONSTER_MS_ = 32 * 60000, ELNAT_LUCKA_MS_ = 20 * 60000, ELNAT_LOGG_ = 20;

/* ---------- Bedömningen (ren räkning, utan anrop) ---------- */

/** Vad ett enskilt prov visar: { typ, niva, v } eller null när det är bra. pagar = typen som redan pågår, den släpper lite senare än den börjar. */
function elnatAvvikelse_(p, pagar) {
  var G = ELNAT_GRANS_, v = p[1], hz = p[2];
  if (v !== null) {
    if (v < G.borta) return { typ: 'borta', niva: 'bad', v: v };
    if (v < (pagar === 'lag' ? G.lagSlapp : G.lag)) return { typ: 'lag', niva: v < G.lagst ? 'bad' : 'warn', v: v };
    if (v > (pagar === 'hog' ? G.hogSlapp : G.hog)) return { typ: 'hog', niva: v > G.hogst ? 'bad' : 'warn', v: v };
  }
  if (hz !== null && hz > 0 && (hz < G.hzLag || hz > G.hzHog)) return { typ: 'hz', niva: 'warn', v: hz };
  return null;
}

/** Svajar spänningen under den senaste halvtimmen? Ger spridningen i volt, annars 0. Prov när nätet är borta räknas inte. */
function elnatSvaj_(prov) {
  var G = ELNAT_GRANS_, sist = prov[prov.length - 1];
  var vs = prov.filter(function (p) { return p[1] !== null && p[1] >= G.borta && sist[0] - p[0] <= ELNAT_FONSTER_MS_; }).map(function (p) { return p[1]; });
  if (vs.length < 4) return 0;
  var hopp = 0, i, bredd = Math.max.apply(null, vs) - Math.min.apply(null, vs);
  for (i = 1; i < vs.length; i++) if (Math.abs(vs[i] - vs[i - 1]) >= G.hopp) hopp++;
  return bredd >= G.svaj && hopp >= G.antal ? bredd : 0;
}

/** Lägger till ett prov [ms, V, Hz] i s och bedömer läget. Ger händelsen { start } eller { slut } när något börjar eller är över, annars null. */
function elnatSteg_(s, p) {
  s.prov = s.prov || []; s.logg = s.logg || [];
  var forra = s.prov[s.prov.length - 1];
  if (forra && p[0] <= forra[0]) return null;   // samma mätning som sist
  s.prov = s.prov.concat([p]).filter(function (x) { return p[0] - x[0] <= ELNAT_FONSTER_MS_; });
  var L = s.lage, nu = elnatAvvikelse_(p, L && L.typ), svaj = nu || L && L.typ !== 'svajig' ? 0 : elnatSvaj_(s.prov);
  if (svaj) nu = { typ: 'svajig', niva: 'warn', v: svaj };
  if (L) {
    if (!nu) {
      s.bra = (s.bra || 0) + 1; L.braFran = L.braFran || p[0];
      if (s.bra < 3) return null;
      var klar = { typ: L.typ, niva: L.niva, varst: L.varst, sedan: L.sedan, slut: L.braFran };
      s.logg = [klar].concat(s.logg).slice(0, ELNAT_LOGG_); s.lage = null; s.bra = 0;
      return { slut: klar };
    }
    s.bra = 0; delete L.braFran;
    if (nu.typ === L.typ) { L.varst = elnatVarst_(L, nu.v); if (nu.niva === 'bad') L.niva = 'bad'; return null; }
    // Ett värre läge tar över (låg spänning som blir ett avbrott), ett lindrigare gör det inte
    if (!(nu.niva === 'bad' && L.niva !== 'bad') && nu.typ !== 'borta') return null;
    L.typ = nu.typ; L.niva = nu.niva; L.varst = nu.v;
    return { start: L };
  }
  if (!nu) return null;
  // Svajet har redan en halvtimme bakom sig. Annars ska provet före också avvika, och ligga nära i tiden
  var fore = forra && p[0] - forra[0] <= ELNAT_LUCKA_MS_ ? elnatAvvikelse_(forra, null) : null;
  if (nu.typ !== 'svajig' && !fore) return null;
  s.bra = 0;
  s.lage = { typ: nu.typ, niva: nu.niva, varst: nu.v, sedan: nu.typ === 'svajig' ? s.prov[0][0] : forra[0] };
  if (fore && fore.typ === nu.typ) s.lage.varst = elnatVarst_(s.lage, fore.v);
  return { start: s.lage };
}

function elnatVarst_(L, v) {
  if (L.typ === 'lag' || L.typ === 'borta') return Math.min(L.varst, v);
  if (L.typ === 'hz') return Math.abs(v - 50) > Math.abs(L.varst - 50) ? v : L.varst;
  return Math.max(L.varst, v);
}

function elnatText_(L) {
  var n = function (x, d) { return String(roundTo_(x, d)).replace('.', ','); };
  return L.typ === 'borta' ? 'Elen från nätet är borta'
    : L.typ === 'lag' ? (L.niva === 'bad' ? 'Mycket låg spänning' : 'Låg spänning') + ', som lägst ' + n(L.varst, 0) + ' V'
    : L.typ === 'hog' ? (L.niva === 'bad' ? 'Mycket hög spänning' : 'Hög spänning') + ', som högst ' + n(L.varst, 0) + ' V'
    : L.typ === 'hz' ? 'Ovanlig frekvens, ' + n(L.varst, 1) + ' Hz'
    : 'Spänningen svajar, ' + n(L.varst, 0) + ' V mellan högst och lägst';
}

/* ---------- Övervakningen ---------- */

function elnatLage_() {
  try { return JSON.parse(prop_('ELNAT_LAGE') || '{}') || {}; } catch (e) { return {}; }
}

/** Växelriktarens senaste mätning ur VRM: [ms, V, Hz] eller null. */
function elnatMatning_() {
  var recs = vrmDiagnostics_(), t = 0, las = function (kod) {
    var r = recs.filter(function (x) { return x.code === kod; })[0];
    if (!r || r.raw === null || r.raw === '' || isNaN(Number(r.raw))) return null;
    t = Math.max(t, (r.ts || 0) * 1000);
    return Number(r.raw);
  };
  var v = las('IV1'), hz = las('IF1');
  return v === null || !t ? null : [t, roundTo_(v, 1), hz === null ? null : roundTo_(hz, 2)];
}

/** Var femte minut, från refreshNow_. Uppgifterna är redan hämtade där, så det blir inga fler anrop till VRM. */
function elnatKolla_() {
  var p = elnatMatning_();
  if (!p) return;
  var s = elnatLage_(), fore = s.prov && s.prov.length ? s.prov[s.prov.length - 1][0] : 0, h = elnatSteg_(s, p);
  if (s.prov[s.prov.length - 1][0] === fore) return;
  PropertiesService.getScriptProperties().setProperty('ELNAT_LAGE', JSON.stringify(s));
  if (h) logJob_('elnät', h.start ? 'OBS' : 'OK', h.start ? elnatText_(h.start) : 'Över: ' + elnatText_(h.slut) + ', från ' + fmtTime_(h.slut.sedan) + ' till ' + fmtTime_(h.slut.slut));
}

/** Läget till sidan och launchern. */
function elnatNu_() {
  var s = elnatLage_(), ut = function (L) { return L ? { typ: L.typ, niva: L.niva, text: elnatText_(L), sedan: L.sedan, slut: L.slut || null } : null; };
  var p = s.prov && s.prov.length ? s.prov[s.prov.length - 1] : [null, null, null];
  return { t: p[0], v: p[1], hz: p[2], lage: ut(s.lage), logg: (s.logg || []).map(ut) };
}

/* ---------- Historiken ---------- */

/** VRM:s historik: { v: [[ms, snitt]], hz: [...] }, äldst först. VRM har inga lägsta och högsta värden för de här koderna. */
function elnatHistorik_(start, end, interval) {
  var rec = vrmGet_('/installations/' + vrmSite_() + '/stats', {
    type: 'custom', 'attributeCodes[]': ['IV1', 'IF1'], interval: interval, start: start, end: end
  }).records || {};
  var serie = function (kod, dec) {
    return (Array.isArray(rec[kod]) ? rec[kod] : []).filter(function (p) { return p && p[1] !== null && p[1] !== undefined; })
      .map(function (p) { return [Number(p[0]), roundTo_(Number(p[1]), dec)]; });
  };
  return { v: serie('IV1', 1), hz: serie('IF1', 2) };
}

function elnatSerie_(dagar) {
  return cached_('vrm:elnat2:' + dagar, dagar === 1 ? 600 : 1800, function () {
    var end = Math.floor(Date.now() / 1000), h = elnatHistorik_(end - dagar * 86400, end, ELNAT_DAGAR_[dagar]);
    return { at: new Date().toISOString(), dagar: dagar, v: h.v, hz: h.hz };
  });
}

/** Åtgärden elnat. params: { dagar: 1, 7 eller 30 }. Ger läget nu, senaste händelserna och historiken. */
function apiElnat_(params) {
  var dagar = ELNAT_DAGAR_[Number(params && params.dagar)] ? Number(params.dagar) : 1;
  return Object.assign({ nu: elnatNu_() }, elnatSerie_(dagar));
}

/** Feedens del elnat, bara till den som frågar efter den (kategorin Elnätet i launcherns Dagen, av som förval). */
function feedElnat_() {
  var n = elnatNu_(), serie = [];
  try { serie = elnatSerie_(1).v; } catch (e) { /* läget visas även utan diagram */ }
  var vs = serie.map(function (p) { return p[1]; }).concat(n.v === null ? [] : [n.v]);
  return {
    v: n.v, hz: n.hz, t: n.t, lage: n.lage, forra: n.logg[0] || null,
    lagst: vs.length ? Math.min.apply(null, vs) : null, hogst: vs.length ? Math.max.apply(null, vs) : null, serie: serie
  };
}
