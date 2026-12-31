/**
 * Den interaktiva bujon på Jessis grejer (web/bujobok.js, Niklas 2026-12-29).
 * Var och en som loggar in har sin egen bok. Vems den är kommer ur inloggningen, aldrig ur anropet.
 * Innehållet är privat: det ligger bara i data/bujo i Drive och får aldrig loggas, gå i en push eller stå i ett felmeddelande.
 *
 * Boken är delad i små filer: ÅÅÅÅ-MM (månadens sidor och dagar), ar-ÅÅÅÅ (årsöversikten), e-<id> (en egen sida), alltid (val och lista över egna
 * sidor) och logg-ÅÅÅÅ-MM. Varje fil är { v: nummer, p: { nyckel: värde } }. Webben bestämmer vad som står i värdena, här kontrolleras bara form och
 * storlek. En ändring byter ett helt värde, så den tål att skickas igen när svaret kom bort.
 *
 * Allt är privat från början. En post på en dag kan delas (dl: 1, Niklas 2026-12-29: "ha en egen, men välja om något ska delas"). Då lägger hubben en
 * kopia i ~delat.json, som Niklas och Jessi ser i sina böcker. Bara den som skrev den kan ändra den, och kopian tas bort när delningen gör det.
 *
 * Loggen skrivs av hubben när en ändring bär en loggrad: en rad per sak (nyckeln), så att den som ändras inte loggas två gånger.
 */
var BUJON_FIL_ = /^(alltid|\d{4}-(0[1-9]|1[0-2])|ar-\d{4}|e-[0-9a-f]{8})$/, BUJON_LAS_ = /^(alltid|\d{4}-(0[1-9]|1[0-2])|ar-\d{4}|e-[0-9a-f]{8}|logg-\d{4}-(0[1-9]|1[0-2]))$/;
var BUJON_NYCKEL_ = /^[a-z]:[\w:.,-]{1,90}$/, BUJON_VARDE_ = 1500, BUJON_MAX_ = 400000, BUJON_LOGG_ = 3000;

/** Action "hubbBujo". params: { filer: { namn: numret webben har }, andra: [{ fil, k, v: värde eller null, logg: { typ, text, d } eller null }] }. */
function apiHubbBujo_(params, session) {
  var vem = String(session.user || ''), ut = { filer: {} };
  if (!vem) throw httpError_(401, 'Logga in');
  var andra = Array.isArray(params.andra) ? params.andra : [], fragar = params.filer && typeof params.filer === 'object' ? params.filer : {};
  if (andra.length > 60 || Object.keys(fragar).length > 16) throw httpError_(400, 'För mycket på en gång');
  if (andra.length) ut.sparat = bujonAndra_(vem, andra, lappVem_(session));
  var jag = lappVem_(session), namn = Object.keys(fragar), utanFarg = 0;
  // Alla filer hämtas med en fråga till cachen. Först efter sparningen: under låset ska den läsa det som gäller just då.
  medForhamtat_(namn.map(function (fil) { return bujonNyckel_(vem, fil); }).concat(jag ? [bujonNyckel_('', 'delat')] : []), function () {
    namn.forEach(function (fil) {
      if (!BUJON_LAS_.test(fil)) throw httpError_(400, 'Ogiltig sida');
      var o = bujonLas_(vem, fil);
      if (Number(fragar[fil]) !== o.v) ut.filer[fil] = o;
    });
    if (jag) { utanFarg = bujonUtanFarg_(jag, bujonLas_('', 'delat').p).length; ut.jag = jag; ut.delade = bujonDelade_(jag); }
  });
  if (utanFarg) bujonFargaDelade_(vem, jag);   // utanför det förhämtade: under låset ska filen läsas på nytt
  // Kalendern (Kalender.js) finns för en månad framåt, och bara för Niklas och Jessi, som i kortet Dagen
  if (params.kalender) ut.kalender = jag ? bujonKalender_(jag) : [];
  return ut;
}

/** Alla ändringar kontrolleras innan något sparas. */
function bujonAndra_(vem, andra, jag) {
  var per = {}, rader = [], v = {};
  andra.forEach(function (a) {
    var fil = String(a && a.fil || ''), k = String(a && a.k || ''), varde = a && a.v;
    if (!BUJON_FIL_.test(fil) || !BUJON_NYCKEL_.test(k)) throw httpError_(400, 'Ogiltig ändring');
    if (varde != null && JSON.stringify(varde).length > BUJON_VARDE_) throw httpError_(400, 'Texten är för lång');
    (per[fil] = per[fil] || []).push([k, varde]);
    if (a.logg !== undefined) rader.push([fil + '|' + k, a.logg]);
  });
  var lock = LockService.getUserLock();
  if (!lock.tryLock(10000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    Object.keys(per).forEach(function (fil) {
      v[fil] = bujonSpara_(vem, fil, function (p) { per[fil].forEach(function (x) { if (x[1] == null) delete p[x[0]]; else p[x[0]] = x[1]; }); });
    });
    if (jag) bujonDela_(jag, andra);
    if (rader.length) {
      var nu = Date.now(), logg = 'logg-' + Utilities.formatDate(new Date(nu), 'Europe/Stockholm', 'yyyy-MM');
      v[logg] = bujonSpara_(vem, logg, function (p) {
        rader.forEach(function (r) {
          var l = r[1];
          if (!l) { delete p[r[0]]; return; }   // ångrat
          p[r[0]] = { t: nu, typ: String(l.typ || '').slice(0, 12), text: String(l.text || '').slice(0, 160), d: /^\d{4}-\d\d-\d\d$/.test(l.d) ? l.d : undefined };
        });
        var alla = Object.keys(p);
        if (alla.length > BUJON_LOGG_) alla.sort(function (a, b) { return p[a].t - p[b].t; }).slice(0, alla.length - BUJON_LOGG_).forEach(function (k) { delete p[k]; });
      });
    }
  } finally { lock.releaseLock(); }
  return v;
}

/** Kopiorna av det som är delat. Filen skrivs bara när något delat ändras. Under lås. */
function bujonDela_(jag, andra) {
  var o = bujonLas_('', 'delat'), poster = andra.filter(function (a) { return /^p:/.test(a.k) && (a.v && a.v.dl || (o.p || {})[jag + '|' + a.k]); });
  if (!poster.length) return;
  bujonSpara_('', 'delat', function (p) {
    poster.forEach(function (a) {
      var v = a.v, k = jag + '|' + a.k;
      // Flyttas en post till en annan månad tas den bort ur den gamla filen: en post i en annan månad får då inte försvinna
      if (v && v.dl) p[k] = { d: String(v.d), t: String(v.t || '').slice(0, 200), kl: v.kl, sl: v.sl, k: v.k ? 1 : undefined, f: bujonFarg_(v.f), av: jag };
      else if (v || p[k] && p[k].d.slice(0, 7) === a.fil) delete p[k];
    });
    var gammal = new Date(Date.now() - 400 * 864e5).toISOString().slice(0, 10);
    Object.keys(p).forEach(function (k) { if (p[k].d < gammal) delete p[k]; });
  });
}
/** Pennans färg följer med det som delas (Jessi 2026-12-30): den andra ser raden i samma färg som den skrevs med. '' = ingen känd färg. */
function bujonFarg_(f) { return /^#[0-9a-f]{6}$/i.test(f) ? String(f) : ''; }
function bujonUtanFarg_(jag, p) { return Object.keys(p || {}).filter(function (k) { return p[k].av === jag && p[k].f === undefined; }); }
/** Det som delades innan färgen följde med får den här, en gång, när den som skrev det öppnar sin bok. */
function bujonFargaDelade_(vem, jag) {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(2000)) return;   // nästa fråga gör det
  try {
    bujonSpara_('', 'delat', function (p) {
      bujonUtanFarg_(jag, p).forEach(function (k) { p[k].f = bujonFarg_(((bujonLas_(vem, p[k].d.slice(0, 7)).p || {})[k.slice(jag.length + 1)] || {}).f); });
    });
  } finally { lock.releaseLock(); }
}
/** Det den andra har delat. */
function bujonDelade_(jag) {
  var p = bujonLas_('', 'delat').p || {};
  return Object.keys(p).filter(function (k) { return p[k].av !== jag; }).map(function (k) { return p[k]; });
}

function bujonNyckel_(vem, fil) { return 'bujon:' + vem + ':' + fil; }
/** Filens id ligger i cachen (partFile_ i Store.js), så att den inte letas upp på namn vid varje sparning. */
function bujonFil_(vem, fil) { return partFile_({ cacheKey: bujonNyckel_(vem, fil), dir: 'bujo', name: vem + '~' + fil + '.json' }); }
function bujonCacha_(vem, fil, text) {
  var cache = CacheService.getScriptCache(), k = bujonNyckel_(vem, fil);
  delaText_(k, text);
  try { if (text.length < 90000) { cache.put(k, text, 21600); return; } } catch (e) { /* för stort: läses från Drive */ }
  cache.remove(k);
}
/** En fil som inte finns är tom. Går den inte att läsa blir det ett fel, aldrig en tom sida. */
function bujonLas_(vem, fil) {
  var hit = cacheText_(bujonNyckel_(vem, fil));
  if (hit) return JSON.parse(hit);
  var f = bujonFil_(vem, fil), o = f ? driveJson_(f) : { v: 0, p: {} };
  bujonCacha_(vem, fil, JSON.stringify(o));
  return o;
}
/** Under lås. Svarar med det nya numret. */
function bujonSpara_(vem, fil, fn) {
  var o = bujonLas_(vem, fil), f = bujonFil_(vem, fil);
  fn(o.p = o.p || {});
  o.v = (Number(o.v) || 0) + 1;
  var text = JSON.stringify(o);
  if (text.length > BUJON_MAX_) throw httpError_(400, 'Sidan är full');
  var cache = CacheService.getScriptCache(), k = bujonNyckel_(vem, fil);
  cache.remove(k);   // går skrivningen fel ska nästa läsning gå till Drive
  if (f) f.setContent(text); else cache.put('id:' + k, dataFolder_('bujo').createFile(vem + '~' + fil + '.json', text, 'application/json').getId(), ID_TTL_);
  bujonCacha_(vem, fil, text);
  return o.v;
}

/** Händelserna ur den vanliga kalendern: [{ d: dagen, kl, titel }]. En händelse över flera dagar blir en rad per dag.
 * Arbetspassen (Niklas 2026-12-30: "så arbetstiderna läggs in automatiskt") står bara på dagen de börjar, med sluttiden i texten, även nattpass. */
function bujonKalender_(jag) {
  var k = feedKalender_(true), ut = [], sedda = {};
  function dagar(h, titel) {
    var tz = h.h ? 'UTC' : KALENDER_TZ_, fran = Utilities.formatDate(new Date(h.b), tz, 'yyyy-MM-dd'), till = Utilities.formatDate(new Date(Math.max(h.b, h.e - 1)), tz, 'yyyy-MM-dd');
    for (var t = Date.parse(fran + 'T12:00:00Z'), n = 0; n < 32; n++, t += 864e5) {
      var d = new Date(t).toISOString().slice(0, 10);
      if (d > till) break;
      var rad = { d: d, kl: h.h || n ? '' : Utilities.formatDate(new Date(h.b), tz, 'HH.mm'), titel: titel }, nyckel = rad.d + '|' + rad.kl + '|' + titel;
      if (!sedda[nyckel]) { sedda[nyckel] = 1; ut.push(rad); }   // samma händelse kan ligga i två kalendrar
    }
  }
  ((k && k.kalendrar) || []).forEach(function (kal) {
    var jobb = kalJobb_(kal);
    if (jobb && kal.dold && jobb.toLowerCase() !== jag) return;
    (kal.handelser || []).forEach(function (h) {
      if (jobb && !h.h) {
        var kl = function (ms, f) { return Utilities.formatDate(new Date(ms), KALENDER_TZ_, f); };
        ut.push({ d: kl(h.b, 'yyyy-MM-dd'), kl: kl(h.b, 'HH.mm'), titel: kalTitel_(kal, h, jag) + ' till ' + kl(h.e, 'HH.mm') });
        return;
      }
      dagar(h, kalTitel_(kal, h, jag));
    });
  });
  kalenderEgna_(jag).forEach(function (kal) { kal.handelser.forEach(function (h) { dagar(h, h.titel); }); });
  return ut.slice(0, 1200);
}

/* ---------- Widgeten Bujjo i GK Launcher ----------
 * Enhetens nyckel säger inte vems telefonen är (de äldre enheterna delar en), så boken kopplas för sig. Den inloggade tar fram en kod på sidan Bujjo och
 * skriver in den i widgeten, som då får en egen nyckel till just den boken. Samma kod går att använda på flera enheter medan den gäller (Niklas 2026-12-29:
 * plattan och mobilen till samma bok), och varje enhet får sin egen nyckel, så de tidigare kopplade ligger kvar. Bara nyckelns SHA-256 sparas, i Script Property BUJON_WIDGET.
 */
var BUJON_KOD_S_ = 600, BUJON_KOPPLADE_ = 12;

function bujonKopplade_() { try { return JSON.parse(prop_('BUJON_WIDGET') || '[]'); } catch (e) { return []; } }
function bujonKoppladeAndra_(fn) {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(10000)) throw httpError_(503, 'Upptaget, försök igen');
  try { var l = fn(bujonKopplade_()); PropertiesService.getScriptProperties().setProperty('BUJON_WIDGET', JSON.stringify(l)); } finally { lock.releaseLock(); }
}
function bujonKodRen_(v) { return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }

/** Action "hubbBujoWidget", från sidan Bujjo. gor: 'kod' = ny engångskod, 'bort' = koppla från id. Svarar alltid med de egna kopplade telefonerna. */
function apiHubbBujoWidget_(params, session) {
  var vem = String(session.user || ''), ut = {};
  if (!vem) throw httpError_(401, 'Logga in');
  if (params.gor === 'kod') {
    var kod = parKod_(sha256Hex_(Utilities.getUuid() + Utilities.getUuid()));
    CacheService.getScriptCache().put('bujonkod:' + bujonKodRen_(kod), vem, BUJON_KOD_S_);
    ut.kod = kod; ut.minuter = BUJON_KOD_S_ / 60;
  } else if (params.gor === 'bort') {
    bujonKoppladeAndra_(function (l) { return l.filter(function (x) { return !(x.u === vem && x.i === String(params.id)); }); });
  }
  ut.telefoner = bujonKopplade_().filter(function (x) { return x.u === vem; }).map(function (x) { return { id: x.i, namn: x.n, t: x.t }; });
  return ut;
}

/** Action "bujowidget", från launchern. params.kod byts mot en nyckel. Annars params.nyckel och samma filer och ändringar som hubbBujo. */
function feedBujo_(params) {
  params = params || {};
  if (params.kod) {
    feedRateLimit_('bujokod', 40);
    var vem = CacheService.getScriptCache().get('bujonkod:' + bujonKodRen_(params.kod));
    if (!vem) throw httpError_(400, 'Koden stämmer inte eller har gått ut. Ta fram en ny kod i Bujjo på hubben, under Pärm.');
    var nyckel = nyLasnyckel_(), id = sha256Hex_(nyckel);
    bujonKoppladeAndra_(function (l) {
      var egna = l.filter(function (x) { return x.u === vem; }).slice(-(BUJON_KOPPLADE_ - 1));
      return l.filter(function (x) { return x.u !== vem; }).concat(egna, [{ i: id.slice(0, 10), h: id, u: vem, n: String(params.namn || 'Telefon').replace(/[<>]/g, '').slice(0, 40), t: Date.now() }]);
    });
    return { nyckel: nyckel };
  }
  if (typeof params.nyckel !== 'string' || params.nyckel.length !== 64) throw httpError_(403, 'Inte kopplad');
  var h = sha256Hex_(params.nyckel), hit = bujonKopplade_().filter(function (x) { return x.h === h; })[0];
  // En borttagen användares telefon får inte läsa vidare
  if (!hit || !prop_('HUB_HASH_' + hit.u)) throw httpError_(403, 'Inte kopplad');
  feedRateLimit_('bujo:' + hit.i, 600);
  var ut = apiHubbBujo_({ filer: params.filer, andra: params.andra, kalender: params.kalender }, { user: hit.u });
  // Födelsedagar och högtidsdagar, med samma regler för delning som i boken (Niklas 2026-12-29: "widgeten ska visa allt som finns i hubben")
  if (params.kalender) ut.dagar = dagarUt_(delatLas_('dagar'), hit.u).dagar;
  return ut;
}
