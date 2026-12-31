/**
 * Kalender via hubben (Niklas 2026-12-25): "Jessi jobb" kom inte fram till launchern eftersom Jessis telefon inte synkar
 * den till sitt eget kalenderlager. Hubben läser kalenderns hemliga iCal-adress i stället (Script Property KALENDER_ICS,
 * sätts under Inställningar → Nycklar) och lämnar händelserna till launchern (feed include "kalender").
 * iCal och inte CalendarApp: en ny OAuth-behörighet skulle stoppa hubbens alla jobb tills ägaren godkänt den.
 * Bara läsning. Adressen är hemlig: den loggas aldrig och skickas aldrig vidare. Beskrivning, deltagare och länkar tas inte med.
 *
 * Andra vägen (Niklas 2026-12-30): kalendern är delad till Niklas, och hans telefon synkar alla pass. Hans launcher skickar den
 * kalendern hit (action "kalenderDela"), och de andra enheterna får den precis som den lästa ur iCal-adressen. Finns samma kalender
 * på båda vägarna gäller iCal. Händelserna ligger bara i data/delat/kalender.json i Drive och loggas aldrig.
 *
 * Niklas egna kalendrar (Niklas 2026-12-31) ligger för sig, i data/delat/kalenderegna.json, och når bara Bujjo och kortet Din dag: hans egna, och Jessis för de
 * kalendrar han själv valt att dela. De får aldrig komma med i feedKalender_, som alla familjens enheter läser.
 */

var KALENDER_DAGAR_ = 32;
var KALENDER_MAX_ = 300;
var KALENDER_TZ_ = 'Europe/Stockholm';

/** Tidszonens förskjutning i ms vid tidpunkten [ms]. */
function kalOffset_(ms, tz) {
  var m = /^([+-])(\d{2})(\d{2})$/.exec(Utilities.formatDate(new Date(ms), tz, 'Z'));
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60000 : 0;
}

/** Väggklocka (som UTC-ms) i en tidszon → verklig tidpunkt. tz null = UTC eller heldag. */
function kalVerklig_(vagg, tz) {
  if (!tz) return vagg;
  var t = vagg - kalOffset_(vagg, tz);
  return vagg - kalOffset_(t, tz);
}

/** "20261225T070000Z", "20261225T070000" + TZID eller "20261225" → { vagg, tz, dag }. */
function kalTid_(v, tzid, forvalTz) {
  var m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(String(v).trim());
  if (!m) return null;
  return {
    vagg: Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)),
    tz: !m[4] || m[7] ? null : (tzid || forvalTz), dag: !m[4]
  };
}

function kalText_(s) {
  return String(s || '').replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').replace(/\s+/g, ' ').trim().slice(0, 120);
}

/** iCal-text → { namn, handelser: [{ uid, start, slut, titel, plats, regel, undantag, ersatter, installd }] }. */
function kalTolka_(text) {
  var ut = { namn: '', tz: KALENDER_TZ_, handelser: [] }, h = null, djup = 0;
  String(text).replace(/\r?\n[ \t]/g, '').split(/\r?\n/).forEach(function (rad) {
    var m = /^([A-Za-z-]+)((?:;[^=:;]+=(?:"[^"]*"|[^;:]*))*):(.*)$/.exec(rad);
    if (!m) return;
    var namn = m[1].toUpperCase(), v = m[3], tz = /;TZID="?([^;:"]+)"?/i.exec(m[2]);
    tz = tz ? tz[1] : null;
    if (namn === 'BEGIN') { if (v === 'VEVENT') { h = { undantag: [] }; djup = 0; } else if (h) djup++; return; }
    if (namn === 'END') { if (v === 'VEVENT') { if (h && h.start) ut.handelser.push(h); h = null; } else if (h) djup--; return; }
    if (!h) {
      if (namn === 'X-WR-CALNAME') ut.namn = kalText_(v);
      if (namn === 'X-WR-TIMEZONE' && /^[A-Za-z]+\/[A-Za-z_\/+-]+$/.test(v.trim())) ut.tz = v.trim();
      return;
    }
    if (djup) return; // t.ex. påminnelser (VALARM)
    if (namn === 'UID') h.uid = v;
    else if (namn === 'SUMMARY') h.titel = kalText_(v);
    else if (namn === 'LOCATION') h.plats = kalText_(v);
    else if (namn === 'DTSTART') h.start = kalTid_(v, tz, ut.tz);
    else if (namn === 'DTEND') h.slut = kalTid_(v, tz, ut.tz);
    else if (namn === 'DURATION') h.langd = kalLangd_(v);
    else if (namn === 'RRULE') h.regel = kalRegel_(v);
    else if (namn === 'EXDATE') v.split(',').forEach(function (x) { var t = kalTid_(x, tz, ut.tz); if (t) h.undantag.push(kalVerklig_(t.vagg, t.tz)); });
    else if (namn === 'RECURRENCE-ID') { var r = kalTid_(v, tz, ut.tz); if (r) h.ersatter = kalVerklig_(r.vagg, r.tz); }
    else if (namn === 'STATUS') h.installd = v.trim().toUpperCase() === 'CANCELLED';
  });
  return ut;
}

function kalLangd_(v) {
  var m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
  return m ? ((+(m[1] || 0) * 7 + +(m[2] || 0)) * 86400 + +(m[3] || 0) * 3600 + +(m[4] || 0) * 60 + +(m[5] || 0)) * 1000 : null;
}

function kalRegel_(v) {
  var r = {};
  v.split(';').forEach(function (d) { var i = d.indexOf('='); if (i > 0) r[d.slice(0, i).toUpperCase()] = d.slice(i + 1).toUpperCase(); });
  var tal = function (k) { return r[k] ? r[k].split(',').map(Number) : null; };
  return {
    freq: r.FREQ, intervall: Math.max(1, Number(r.INTERVAL) || 1), antal: Number(r.COUNT) || 0, till: r.UNTIL || null,
    dagar: r.BYDAY ? r.BYDAY.split(',').map(function (x) {
      var m = /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(x);
      return m ? { n: Number(m[1] || 0), d: ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'].indexOf(m[2]) } : null;
    }).filter(Boolean) : null,
    manadsdagar: tal('BYMONTHDAY'), manader: tal('BYMONTH'), plats: tal('BYSETPOS'),
    veckostart: Math.max(0, ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'].indexOf(r.WKST || 'MO'))
  };
}

/** Dagarna i en månad som regeln pekar ut (UTC-ms för midnatt). */
function kalManad_(ar, man, regel, startDag) {
  var sista = new Date(Date.UTC(ar, man + 1, 0)).getUTCDate(), ut = [];
  for (var d = 1; d <= sista; d++) {
    var vd = new Date(Date.UTC(ar, man, d)).getUTCDay(), ok = true;
    if (regel.manadsdagar) ok = regel.manadsdagar.some(function (x) { return x === d || (x < 0 && sista + x + 1 === d); });
    else if (!regel.dagar) ok = d === startDag;
    if (ok && regel.dagar) {
      ok = regel.dagar.some(function (x) {
        return x.d === vd && (!x.n || (x.n > 0 ? Math.ceil(d / 7) === x.n : Math.ceil((sista - d + 1) / 7) === -x.n));
      });
    }
    if (ok) ut.push(Date.UTC(ar, man, d));
  }
  return ut;
}

/** Alla starttider (väggklocka) för en händelse fram till [tillVagg]. */
function kalStarter_(h, tillVagg) {
  var s = h.start.vagg, r = h.regel;
  if (!r || ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].indexOf(r.freq) < 0) return [s];
  var DAG = 864e5, dag0 = Math.floor(s / DAG) * DAG, kl = s - dag0, sd = new Date(s), ut = [];
  var tt = r.till ? kalTid_(r.till, null, null) : null;
  // UNTIL med klockslag är UTC och jämförs med verklig tid; bara datum gäller hela den dagen.
  var forSent = function (v) { return tt && (tt.dag ? Math.floor(v / DAG) * DAG > tt.vagg : kalVerklig_(v, h.start.tz) > tt.vagg); };
  var manadOk = function (t) { return !r.manader || r.manader.indexOf(new Date(t).getUTCMonth() + 1) >= 0; };
  var antal = 0;
  for (var i = 0; i < 20000; i++) {
    var lista = [], n = i * r.intervall, forst;
    if (r.freq === 'DAILY') {
      forst = dag0 + n * DAG;
      var dt = new Date(forst), sist = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
      if (manadOk(forst) && (!r.dagar || r.dagar.some(function (x) { return x.d === dt.getUTCDay(); })) &&
        (!r.manadsdagar || r.manadsdagar.some(function (x) { return x === dt.getUTCDate() || (x < 0 && sist + x + 1 === dt.getUTCDate()); }))) lista = [forst];
    } else if (r.freq === 'WEEKLY') {
      forst = dag0 - ((sd.getUTCDay() - r.veckostart + 7) % 7) * DAG + n * 7 * DAG;
      var valda = r.dagar ? r.dagar.map(function (x) { return x.d; }) : [sd.getUTCDay()];
      for (var k = 0; k < 7; k++) if (valda.indexOf(new Date(forst + k * DAG).getUTCDay()) >= 0 && manadOk(forst + k * DAG)) lista.push(forst + k * DAG);
    } else if (r.freq === 'MONTHLY') {
      forst = Date.UTC(sd.getUTCFullYear(), sd.getUTCMonth() + n, 1);
      if (manadOk(forst)) lista = kalManad_(new Date(forst).getUTCFullYear(), new Date(forst).getUTCMonth(), r, sd.getUTCDate());
    } else {
      var ar = sd.getUTCFullYear() + n;
      forst = Date.UTC(ar, 0, 1);
      (r.manader || [sd.getUTCMonth() + 1]).slice().sort(function (a, b) { return a - b; }).forEach(function (m) {
        lista = lista.concat(kalManad_(ar, m - 1, r, sd.getUTCDate()));
      });
    }
    if (forst > tillVagg) return ut;
    if (r.plats) lista = lista.filter(function (x, j) { return r.plats.indexOf(j + 1) >= 0 || r.plats.indexOf(j - lista.length) >= 0; });
    for (var q = 0; q < lista.length; q++) {
      var v = lista[q] + kl;
      if (v < s) continue;
      if (forSent(v)) return ut;
      if (v <= tillVagg) ut.push(v);
      if (r.antal && ++antal >= r.antal) return ut;
    }
  }
  return ut;
}

/** Händelserna mellan två tidpunkter: [{ b, e, h, titel, plats }]. Heldagar (h) räknas i UTC-midnatt, som i Android. */
function kalHandelser_(kal, fran, till) {
  var flyttade = {}, ut = [];
  kal.handelser.forEach(function (h) { if (h.ersatter != null) flyttade[h.uid + '|' + h.ersatter] = true; });
  kal.handelser.forEach(function (h) {
    if (h.installd) return;
    var s0 = kalVerklig_(h.start.vagg, h.start.tz);
    var langd = h.slut ? kalVerklig_(h.slut.vagg, h.slut.tz) - s0 : (h.langd != null ? h.langd : (h.start.dag ? 864e5 : 0));
    // Väggklockan räknas om per tillfälle, så att ett pass kl 7 är kl 7 även efter sommartidsbytet.
    var vaggLangd = h.slut && h.slut.tz === h.start.tz ? h.slut.vagg - h.start.vagg : null;
    (h.ersatter != null ? [h.start.vagg] : kalStarter_(h, till + 864e5)).forEach(function (v) {
      var b = kalVerklig_(v, h.start.tz);
      if (h.ersatter == null && (flyttade[h.uid + '|' + b] || h.undantag.indexOf(b) >= 0)) return;
      var e = vaggLangd != null ? kalVerklig_(v + vaggLangd, h.start.tz) : b + langd;
      if (e < fran || b > till) return;
      ut.push({ b: b, e: e, h: h.start.dag, titel: h.titel || '', plats: h.plats || '' });
    });
  });
  return ut.sort(function (a, b) { return a.b - b.b; }).slice(0, KALENDER_MAX_);
}

/**
 * Launcherns flöde (include "kalender"): { kalendrar: [{ namn, handelser }], fel }, eller null när varken adress eller delad kalender finns.
 * fel gäller bara när ingen kalender är färsk. hela = allt som telefonen delat, även äldre och längre fram (för Bujjo), annars samma dagar som iCal.
 */
function feedKalender_(hela) {
  var ics = kalenderIcs_(), delad = kalenderDelad_(hela);
  if (!delad) return ics;
  if (!ics || ics.fel && !delad.fel) return delad;
  if (ics.fel) return ics.kalendrar.length ? ics : delad;
  var namn = function (k) { return k.namn.trim().toLowerCase(); }, har = ics.kalendrar.map(namn);
  return { kalendrar: ics.kalendrar.concat(delad.fel ? [] : delad.kalendrar.filter(function (k) { return har.indexOf(namn(k)) < 0; })), fel: null };
}

/* ---------- Kalendern som en telefon delar ---------- */

var KALENDER_GAMMAL_MS_ = 2 * 864e5;   // telefonen hör av sig minst var tolfte timme

/**
 * Action "kalenderDela" från launchern. params: { enhet, gor: 'spara', namn, egenBujjo, handelser: [{ b, e, h, titel, plats }] }
 * ersätter allt som delats förut, { gor: 'bort' } tar bort det. egenBujjo false = passen syns inte i Niklas egen Bujjo, bara i Jessis. KALENDER_DELAD säger om något är delat, så att Drive inte läses i onödan.
 */
function feedKalenderDela_(params, enhet) {
  params = params && typeof params === 'object' ? params : {};
  var id = delatEnhetId_(params, enhet), props = PropertiesService.getScriptProperties();
  if (params.gor === 'bort') {
    if (prop_('KALENDER_DELAD')) delatAndra_('kalender', id, function (o) { delete o.kalender; });
    props.deleteProperty('KALENDER_DELAD');
    return { antal: 0 };
  }
  if (params.gor === 'egna') return kalenderEgnaSpara_(params, id);
  var namn = kalRen_(params.namn, 60);
  if (params.gor !== 'spara' || !namn || !Array.isArray(params.handelser)) throw httpError_(400, 'Ogiltig kalender');
  var lista = kalHandelserIn_(params.handelser, KALENDER_MAX_);
  delatAndra_('kalender', id, function (o) { o.kalender = { namn: namn, t: Date.now(), dold: params.egenBujjo === false || undefined, handelser: lista }; });
  if (!prop_('KALENDER_DELAD')) props.setProperty('KALENDER_DELAD', '1');
  return { antal: lista.length };
}

function kalHandelserIn_(lista, max) {
  return lista.slice(0, max).map(function (h) {
    h = h && typeof h === 'object' ? h : {};
    var b = Number(h.b), e = Number(h.e);
    if (!(b > 0 && e >= b && e < 1e14)) throw httpError_(400, 'Ogiltig händelse');
    return { b: b, e: e, h: h.h === true, titel: kalRen_(h.titel, 120), plats: kalRen_(h.plats, 120) };
  });
}

/* ---------- Niklas egna kalendrar, bara till Bujjo ---------- */

var KALENDER_EGNA_MAX_ = 500;   // händelser sammanlagt

/** gor 'egna': { kalendrar: [{ namn, min: i Niklas Bujjo, jessi: delad till Jessis, handelser }] } ersätter det som fanns. Tom lista tar bort allt. */
function kalenderEgnaSpara_(params, id) {
  if (!Array.isArray(params.kalendrar) || params.kalendrar.length > 30) throw httpError_(400, 'Ogiltig kalender');
  var kvar = KALENDER_EGNA_MAX_, props = PropertiesService.getScriptProperties();
  var kal = params.kalendrar.map(function (k) {
    k = k && typeof k === 'object' ? k : {};
    if (!Array.isArray(k.handelser)) throw httpError_(400, 'Ogiltig kalender');
    var ut = { namn: kalRen_(k.namn, 60), min: k.min === true, jessi: k.jessi === true, handelser: kalHandelserIn_(k.handelser, kvar) };
    kvar -= ut.handelser.length;
    return ut;
  }).filter(function (k) { return k.min || k.jessi; });
  if (kal.length || prop_('KALENDER_EGNA')) delatAndra_('kalenderegna', id, function (o) { o.kalendrar = kal; });
  if (kal.length) props.setProperty('KALENDER_EGNA', '1'); else props.deleteProperty('KALENDER_EGNA');
  return { antal: KALENDER_EGNA_MAX_ - kvar };
}

/** Det av Niklas egna kalendrar som får stå i boken hos jag ('niklas' | 'jessi'). Hos Jessi står det vems det är. */
function kalenderEgna_(jag) {
  if (!prop_('KALENDER_EGNA')) return [];
  var l;
  try { l = delatLas_('kalenderegna').kalendrar || []; } catch (e) { console.error('kalender: de egna kunde inte läsas'); return []; }
  return l.filter(function (k) { return jag === 'niklas' ? k.min === true : jag === 'jessi' && k.jessi === true; }).map(function (k) {
    return { namn: k.namn, handelser: k.handelser.map(function (h) {
      var titel = h.titel || k.namn || 'Upptaget';
      return { b: h.b, e: h.e, h: h.h, titel: jag === 'niklas' ? titel : 'Niklas: ' + titel };
    }) };
  });
}

function kalRen_(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\s]+/g, ' ').trim().slice(0, max); }

/** Den delade kalendern i samma form som iCal-kalendern, eller null när ingen delas. */
function kalenderDelad_(hela) {
  if (!prop_('KALENDER_DELAD')) return null;
  var k, nu = Date.now();
  try { k = delatLas_('kalender').kalender; } catch (e) { console.error('kalender: den delade kunde inte läsas'); return { kalendrar: [], fel: 'Kalendern svarar inte' }; }
  if (!k) return null;
  return {
    kalendrar: [{ namn: k.namn, dold: k.dold, handelser: hela ? k.handelser : k.handelser.filter(function (h) { return h.e >= nu - 2 * 864e5 && h.b <= nu + KALENDER_DAGAR_ * 864e5; }) }],
    fel: nu - k.t > KALENDER_GAMMAL_MS_ ? 'Telefonen som delar kalendern har inte hört av sig på två dygn' : null
  };
}

/** Vems arbetstider kalendern är ("Jessi jobb" → "Jessi"), eller null när den inte är en jobbkalender. */
function kalJobb_(kal) {
  var m = /^(\S+?)s?\s+jobb$/i.exec(String(kal.namn || '').trim());
  return m ? m[1] : null;
}
/** Passets text för den som läser (jag = 'niklas' | 'jessi'): "Jobbar" i den egna boken, "Jessi jobbar" hos den andra. Andra kalendrar får sin titel. */
function kalTitel_(kal, h, jag) {
  var vem = kalJobb_(kal), titel = h.titel || '';
  if (!vem) return titel || kal.namn || 'Upptaget';
  var egen = vem.toLowerCase() === jag;
  if (!titel || /^(arbetstid|arbete|arbetspass|arbetar|jobb|jobbar|pass)$/i.test(titel)) return egen ? 'Jobbar' : vem + ' jobbar';
  return egen ? titel : vem + ': ' + titel;
}

/** Kalendern ur den hemliga iCal-adressen, eller null när ingen adress är satt. */
function kalenderIcs_() {
  var url = prop_('KALENDER_ICS');
  if (!url) return null;
  var cache = CacheService.getScriptCache(), sparad = null;
  try { sparad = JSON.parse(cache.get('kalender:ics') || 'null'); } catch (e) { /* hämtas om */ }
  if (sparad && Date.now() - sparad.t < 10 * 60000) return sparad.data;
  var data;
  try {
    var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: false });
    var text = res.getResponseCode() === 200 ? res.getContentText('UTF-8') : '';
    if (text.indexOf('BEGIN:VCALENDAR') < 0) throw new Error('svar ' + res.getResponseCode());
    var kal = kalTolka_(text);
    data = { kalendrar: [{ namn: kal.namn || 'Kalender', handelser: kalHandelser_(kal, Date.now() - 2 * 864e5, Date.now() + KALENDER_DAGAR_ * 864e5) }], fel: null };
  } catch (e) {
    // Felet loggas utan detaljer: UrlFetch skriver annars ut den hemliga adressen.
    console.error('kalender: kunde inte läsas');
    data = { kalendrar: (sparad && sparad.data.kalendrar) || [], fel: 'Kalendern svarar inte' };
  }
  try { cache.put('kalender:ics', JSON.stringify({ t: Date.now(), data: data }), 21600); } catch (e) { /* för stor: hämtas nästa gång */ }
  return data;
}
