/**
 * Kortet Dagen på hubbens sida Jessis grejer (web/dagen.js, Niklas 2026-12-29), efter launcherns widget Dagen.
 * Det mesta har webben redan egna åtgärder för. Här finns bara kalendern (Kalender.js), som annars bara går till launchern.
 * Bara de två som skriver lappar till varandra får den. Titlar och platser loggas aldrig.
 */

/** Action "hubbDagen": { kalender: [{ b, e, h: heldag, titel, plats, namn: kalendern }] } för i dag och i morgon. */
function apiHubbDagen_(session) {
  var jag = lappVem_(session);
  if (!jag) return { kalender: [] };
  var k = feedKalender_(), ut = [];
  if (!k) return { kalender: [] };
  function dag(ms, tz) { return Utilities.formatDate(new Date(ms), tz, 'yyyy-MM-dd'); }
  var idag = dag(Date.now(), KALENDER_TZ_), imorgon = dag(Date.parse(idag + 'T12:00:00Z') + 864e5, 'UTC');
  (k.kalendrar || []).forEach(function (kal) {
    (kal.handelser || []).forEach(function (h) {
      // Heldagar räknas i UTC-midnatt och slutar vid nästa midnatt
      var tz = h.h ? 'UTC' : KALENDER_TZ_, fran = dag(h.b, tz), till = dag(Math.max(h.b, h.e - 1), tz);
      if (till < idag || fran > imorgon) return;
      ut.push({ b: h.b, e: h.e, h: !!h.h, titel: kalJobb_(kal) ? kalTitel_(kal, h, jag) : h.titel, plats: h.plats, namn: kal.namn || '', dagar: [fran <= idag && till >= idag, fran <= imorgon && till >= imorgon] });
    });
  });
  return { kalender: ut.sort(function (a, b) { return a.b - b.b; }).slice(0, 30), fel: k.fel || null };
}

/* ---------- Kortet Din dag (web/dindag.js, Niklas 2026-12-31) ----------
 * Samma sammanfattning som i launcherns Kalender (ui/DagSamman.kt). Här läses det som webben inte får själv: kalendern med ens egna kalendrar, arbetspassen,
 * hur långt det är till platserna och familjens födelsedagar. Räkningen mot väder, elpris och klockan görs i webben.
 * Hemmets och jobbets lägen lämnar aldrig servern, bara minuter och kilometer. Av platserna i kalendern frågar Googles kartor bara efter just platsen,
 * med en grov ruta runt trakten. Restiden är en uppskattning ur avståndet, utan trafik.
 */
var DINDAG_KLOCKA_ = /^([01]\d|2[0-3]):[0-5]\d$/, DINDAG_LANGST_KM_ = 300;

/**
 * Action "dinDag". params.gor 'val' sparar { marginal } | { plats: id, min } | { arbete: ['HH:MM', 'HH:MM'] | null } för den inloggade, i data/delat/dindag.json.
 * Svar: { jag, handelser: [{ b, e, h, titel, plats, under, annans, jobb, dagar: [i dag, i morgon], res: { id, min, km, fran, egen } }], arbete, arbeteEget, marginal, fodda }.
 * jag är null för andra än Niklas och Jessi, och då finns inget mer.
 */
function apiDinDag_(params, session) {
  var jag = lappVem_(session);
  if (!jag) return { jag: null };
  if (params.gor === 'val') dinDagSpara_(jag, params);
  var egna = dinDagVal_(jag), hem = hemPlats_(), resa = dinDagJobb_(jag), pass = dinDagPass_(jag, egna, resa);
  var lista = dinDagLista_(jag, pass);
  dinDagResor_(lista, egna.rest || {}, hem, resa);
  return {
    jag: jag, handelser: lista, arbete: egna.arbete || (resa && resa.start ? [resa.start, resa.slut] : null), arbeteEget: !!egna.arbete, kalenderpass: pass.kalender,
    marginal: egna.marginal == null ? 5 : egna.marginal, fodda: jag === 'niklas' ? dinDagFodda_(jag) : []
  };
}

function dinDagVal_(jag) { return (delatLas_('dindag').vem || {})[jag] || {}; }
function dinDagSpara_(jag, p) {
  var min = function (v, max) { v = Math.round(Number(v)); if (!(v >= 0 && v <= max)) throw httpError_(400, 'Ogiltig tid'); return v; };
  if (p.plats != null && !/^[0-9a-f]{12}$|^jobbet$/.test(p.plats)) throw httpError_(400, 'Ogiltig plats');
  if (p.arbete && !(Array.isArray(p.arbete) && p.arbete.length === 2 && p.arbete.every(function (t) { return DINDAG_KLOCKA_.test(t); }) && p.arbete[0] !== p.arbete[1])) throw httpError_(400, 'Ogiltig arbetstid');
  delatAndra_('dindag', '', function (o) {
    var alla = o.vem = o.vem || {}, x = alla[jag] = alla[jag] || {};
    if (p.marginal != null) x.marginal = min(p.marginal, 60);
    if (p.plats != null) {
      x.rest = x.rest || {};
      delete x.rest[p.plats];   // sist i ordningen, så att den äldsta är den som glöms
      x.rest[p.plats] = min(p.min, 600);
      var k = Object.keys(x.rest);
      if (k.length > 200) delete x.rest[k[0]];
    }
    if (p.arbete !== undefined) { if (p.arbete) x.arbete = p.arbete.slice(); else delete x.arbete; }
  });
}

/** Den inloggades rad i TRAFIK_RESOR, om den finns. */
function dinDagJobb_(jag) {
  return trafikResor_().filter(function (r) { return r.namn.toLowerCase().split(' ')[0] === jag; })[0] || null;
}

/** De egna arbetspassen i dag och i morgon: ur den egna jobbkalendern, annars de fasta tiderna måndag till fredag. Röda dagar tar webben bort (bujo.js har dem). */
function dinDagPass_(jag, egna, resa) {
  var k = feedKalender_(), ut = [], hittad = false;
  ((k && k.kalendrar) || []).forEach(function (kal) {
    if ((kalJobb_(kal) || '').toLowerCase() !== jag) return;
    hittad = true;
    (kal.handelser || []).forEach(function (h) { if (!h.h && h.e > h.b) ut.push({ b: h.b, e: h.e }); });
  });
  if (!hittad) {
    var tid = egna.arbete || (resa && resa.start ? [resa.start, resa.slut] : null);
    if (tid) ut = trafikPass_({ start: tid[0], slut: tid[1] });
  }
  ut.kalender = hittad;
  return ut;
}

function dinDagLista_(jag, pass) {
  function dag(ms, tz) { return Utilities.formatDate(new Date(ms), tz, 'yyyy-MM-dd'); }
  var idag = dag(Date.now(), KALENDER_TZ_), imorgon = dag(Date.parse(idag + 'T12:00:00Z') + 864e5, 'UTC'), ut = [], sedda = {}, k = feedKalender_();
  function lagg(h, x) {
    var tz = h.h ? 'UTC' : KALENDER_TZ_, fran = dag(h.b, tz), till = dag(Math.max(h.b, h.e - 1), tz);
    if (till < idag || fran > imorgon) return;
    // Samma händelse kan ligga i två kalendrar
    var n = h.b + '|' + h.e + '|' + x.titel.toLowerCase();
    if (sedda[n]) return;
    sedda[n] = 1;
    ut.push({ b: h.b, e: h.e, h: !!h.h, titel: x.titel, plats: h.plats || '', under: x.under || '', annans: !!x.annans, jobb: !!x.jobb, dagar: [fran <= idag && till >= idag, fran <= imorgon && till >= imorgon] });
  }
  // Ett eget pass i kalendern är passet, och står inte två gånger
  function arPass(h) { return !h.h && pass.some(function (p) { return p.b === h.b; }); }
  ((k && k.kalendrar) || []).forEach(function (kal) {
    var vem = (kalJobb_(kal) || '').toLowerCase();
    if (vem && kal.dold && vem !== jag) return;
    (kal.handelser || []).forEach(function (h) { lagg(h, { titel: kalTitel_(kal, h, jag), under: vem ? '' : kal.namn, annans: vem && vem !== jag, jobb: vem === jag || !vem && arPass(h) }); });
  });
  // Hos Jessi är det Niklas delat med henne hans, och ger inga resor
  kalenderEgna_(jag).forEach(function (kal) { kal.handelser.forEach(function (h) { lagg(h, { titel: h.titel, under: kal.namn, annans: jag !== 'niklas', jobb: jag === 'niklas' && arPass(h) }); }); });
  pass.forEach(function (p) { if (!ut.some(function (h) { return h.jobb && h.b === p.b; })) lagg({ b: p.b, e: p.e, h: false }, { titel: 'Jobbet', jobb: true }); });
  return ut.sort(function (a, b) { return (b.h ? 1 : 0) - (a.h ? 1 : 0) || a.b - b.b; }).slice(0, 60);
}

/* ---------- Resorna ---------- */
function dinDagKm_(a, b) {
  var x = (b.lon - a.lon) * 111.2 * Math.cos((a.lat + b.lat) / 2 * Math.PI / 180), y = (b.lat - a.lat) * 111.2;
  return Math.sqrt(x * x + y * y);
}
/** Restid med bil ur vägens längd, uppåt till hela fem minuter. Långsammare på korta sträckor, där det mesta är tätort. */
function dinDagMin_(vag) { return Math.max(5, Math.ceil(vag / Math.min(80, 28 + 0.85 * vag) * 60 / 5) * 5); }
/** Går det att åka dit? Länkar och möten på nätet är ingen plats. */
function dinDagArPlats_(s) { return !!s && !/https?:\/\/|\b(teams|zoom|meet|online|telefon)\b/i.test(s); }

/** Man åker från förra stället om det slutar mindre än tre timmar innan, annars hemifrån. */
function dinDagResor_(lista, rest, hem, jobb) {
  var forra = null;
  lista.filter(function (p) { return !p.h && !p.annans; }).sort(function (a, b) { return a.b - b.b; }).forEach(function (p) {
    var har = dinDagArPlats_(p.plats);
    if (!har && !p.jobb) return;
    var id = p.jobb ? 'jobbet' : sha256Hex_(p.plats.toLowerCase().replace(/\s+/g, ' ').trim()).slice(0, 12);
    var mal = p.jobb ? jobb && { lat: jobb.lat, lon: jobb.lon } : p.e > Date.now() && hem ? dinDagSlaUpp_(p.plats, id, hem) : null;
    var fran = forra && p.b >= forra.p.e && p.b - forra.p.e <= 3 * 36e5 ? forra : null, start = fran ? fran.lage : hem;
    var km = mal && start ? dinDagKm_(start, mal) : null;
    if (mal) forra = { p: p, lage: mal };
    var egen = Object.prototype.hasOwnProperty.call(rest, id), vag = km == null ? null : km * 1.35;   // vägen är ungefär en tredjedel längre än fågelvägen
    p.res = { id: id, min: egen ? rest[id] : vag == null ? null : km < 0.4 ? 0 : dinDagMin_(vag), km: vag == null ? null : Math.round(vag), fran: fran ? fran.p.jobb ? 'jobbet' : fran.p.titel : '', egen: egen };
  });
}

/** Platsens läge ur Googles kartor, eller null. Det som inte hittas provas igen efter en stund. Platser och svar loggas aldrig. */
function dinDagSlaUpp_(plats, id, hem) {
  var cache = CacheService.getScriptCache(), n = 'dindag:plats:' + id, hit = cache.get(n), ut = null;
  if (hit) return JSON.parse(hit);
  try {
    var lat = Math.round(hem.lat), lon = Math.round(hem.lon);
    var svar = Maps.newGeocoder().setLanguage('sv').setRegion('se').setBounds(lat - 1.5, lon - 2.5, lat + 1.5, lon + 2.5).geocode(plats.replace(/\s*\n\s*/g, ', ').slice(0, 200));
    var r = svar && svar.status === 'OK' && svar.results[0], l = r && r.geometry && r.geometry.location;
    if (l && !(r.types || []).some(function (t) { return t === 'country' || /^administrative_area/.test(t); })) {
      // Utan siffror i texten är det inte säkert en adress: då ska platsen ligga i trakten
      if (dinDagKm_(hem, { lat: l.lat, lon: l.lng }) <= (/\d/.test(plats) ? DINDAG_LANGST_KM_ : 130)) ut = { lat: roundTo_(l.lat, 4), lon: roundTo_(l.lng, 4) };
    }
  } catch (e) { console.error('dinDag: platsen kunde inte slås upp'); }
  cache.put(n, JSON.stringify(ut), ut ? 21600 : 900);
  return ut;
}

/** Familjens födelsedagar i dag och i morgon, ur kontona på Ronnys sida: [{ namn, om: 0 | 1, ar, jag }]. ar = det man fyller. */
function dinDagFodda_(jag) {
  try {
    var alla = feedFodda_(), ut = [];
    [0, 1].forEach(function (n) {
      var d = Utilities.formatDate(new Date(Date.now() + n * 864e5), KALENDER_TZ_, 'yyyy-MM-dd').split('-').map(Number);
      alla.forEach(function (f) { if (f.man === d[1] && f.d === d[2]) ut.push({ namn: f.namn.split(' ')[0], om: n, ar: f.ar ? d[0] - f.ar : null, jag: f.namn.split(' ')[0].toLowerCase() === jag }); });
    });
    return ut;
  } catch (e) { console.error('dinDag: födelsedagarna kunde inte läsas'); return []; }
}
