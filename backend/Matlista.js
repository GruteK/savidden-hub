/**
 * Ronnys matlista (Niklas 2026-12-25): lunch och middag på Liljegården, för GK Launchers widget "Ronnys mat"
 * (feed include "matlista"). Hämtas från samma öppna menysida som Ronnys hub använder (Ronnyhubs Meny.gs):
 *   1) /FetchTheMenu/{"Kommunkod":"0381","LänkNamn":"Liljegardens_kok"}  → köket (id, mall)
 *   2) /FetchTheMenuObject?ParentID=…&Vecka=…&År=…                       → veckans dagar (Datum + Maträtt)
 * Ronnyhub läses eller ändras aldrig. Idag och sex dagar framåt sparas i Script Property MATLISTA och hämtas om
 * var tredje timme. Svarar inte menysidan används den sparade listan, och nästa försök görs tidigast efter 30 minuter.
 * FEED_MATLISTA=0 stänger av.
 */

var MATLISTA_BAS_ = 'https://menugo.se';
var MATLISTA_FRAGA_ = { Kommunkod: '0381', 'LänkNamn': 'Liljegardens_kok' };
var MATLISTA_DAGAR_ = 7;

/** Vilket kök menyn gäller ligger i Script Property MATLISTA_KOK, inte i repot (Niklas 2026-12-29). */
function matlistaKok_() { return JSON.parse(prop_('MATLISTA_KOK') || 'null') || MATLISTA_FRAGA_; }

/** Engångsflytt: sparar köket i MATLISTA_KOK, så att det sedan kan tas bort ur koden. Körs från jobGithubUpdate. */
function matlistaFlyttaKok_() {
  if (prop_('MATLISTA_KOK')) return;
  PropertiesService.getScriptProperties().setProperty('MATLISTA_KOK', JSON.stringify(MATLISTA_FRAGA_));
  logJob_('matlista', 'OK', 'Köket sparat i MATLISTA_KOK: ' + (JSON.stringify(matlistaKok_()) === JSON.stringify(MATLISTA_FRAGA_) && !!prop_('MATLISTA_KOK')));
}

function matlistaHamta_(url) {
  var res = UrlFetchApp.fetch(url, {
    muteHttpExceptions: true, followRedirects: true,
    headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; SaviddenHub)' }
  });
  if (res.getResponseCode() !== 200) throw new Error('Menysidan svarade ' + res.getResponseCode());
  return JSON.parse(res.getContentText('UTF-8'));
}

/** "yyyy-MM-dd" plus n dagar. Räknas i UTC så att sommartid aldrig flyttar datumet. */
function matlistaPlus_(d, n) { return new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10); }

/** ISO-vecka och dess år för "yyyy-MM-dd". */
function matlistaVecka_(d) {
  var t = new Date(d + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  var ar = t.getUTCFullYear();
  return { vecka: Math.ceil(((t.getTime() - Date.UTC(ar, 0, 1)) / 864e5 + 1) / 7), ar: ar };
}

/** "Lunch: Lasagne" → { mal: "Lunch", namn: "Lasagne" }. Utan känd måltid blir mal tom. */
function matlistaRatt_(r) {
  var s = String((r && r.Namn) || '').replace(/\s+/g, ' ').trim();
  var m = /^(frukost|lunch|middag|kvällsmat|dessert|efterrätt)\s*:\s*(.+)$/i.exec(s);
  return m ? { mal: m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase(), namn: m[2].slice(0, 160) } : { mal: '', namn: s.slice(0, 160) };
}

/** Dagarna från idag med rätter: { "yyyy-MM-dd": [{ mal, namn }] }. Kastar fel om den här veckan inte går att läsa. */
function matlistaDagar_(idag) {
  var kok = matlistaHamta_(MATLISTA_BAS_ + '/FetchTheMenu/' + encodeURIComponent(JSON.stringify(matlistaKok_()))).CacheObjekt;
  if (!kok || !kok._id) throw new Error('Menysidan hittar inte köket');
  var veckor = {}, ut = {};
  for (var i = 0; i < MATLISTA_DAGAR_; i++) {
    var d = matlistaPlus_(idag, i), v = matlistaVecka_(d), nyckel = v.ar + '-' + v.vecka;
    if (!veckor[nyckel]) {
      var q = { ParentID: kok._id, OrganisationID: kok.OrganisationID || '', TemplateID: (kok.Mall && kok.Mall._id) || '',
        Vecka: v.vecka, 'År': v.ar, h: 0, hID: kok.HistorikObjID || '' };
      var svar = {};
      try {
        svar = matlistaHamta_(MATLISTA_BAS_ + '/FetchTheMenuObject?' + Object.keys(q).map(function (k) {
          return encodeURIComponent(k) + '=' + encodeURIComponent(q[k]);
        }).join('&')) || {};
      } catch (e) { if (i === 0) throw e; } // nästa vecka är kanske inte publicerad än
      // Veckans egna dagar går före mallens, som på menysidan.
      var dagar = {};
      [svar._templateWeek, svar._week].forEach(function (w) {
        ((w && w.DatumObjekt) || []).forEach(function (x) { dagar[x.Datum] = x; });
      });
      veckor[nyckel] = dagar;
    }
    var ratter = ((veckor[nyckel][d] || {})['Maträtt'] || []).map(matlistaRatt_).filter(function (r) { return r.namn; });
    if (ratter.length) ut[d] = ratter;
  }
  return ut;
}

/** Launcherns flöde (include "matlista"): { dagar: [{ d, ratter: [{ mal, namn }] }], fel }. */
function feedMatlista_() {
  if ((prop_('FEED_MATLISTA') || '1') !== '1') return null;
  var props = PropertiesService.getScriptProperties(), cache = CacheService.getScriptCache();
  var idag = Utilities.formatDate(new Date(), 'Europe/Stockholm', 'yyyy-MM-dd');
  var sparad = null;
  try { sparad = JSON.parse(prop_('MATLISTA') || 'null'); } catch (e) { /* hämtas om */ }
  var farsk = sparad && sparad.idag === idag && Date.now() - sparad.t < 3 * 36e5;
  if (!farsk && !cache.get('matlista:paus')) {
    // Pausen sätts före hämtningen, så att flera telefoner inte frågar menysidan samtidigt.
    cache.put('matlista:paus', '1', 1800);
    try {
      var nya = matlistaDagar_(idag), forra = (sparad && sparad.dagar) || {};
      // Saknas en dag nu behålls det som redan fanns för den.
      Object.keys(forra).forEach(function (d) { if (d >= idag && !nya[d]) nya[d] = forra[d]; });
      sparad = { idag: idag, t: Date.now(), dagar: nya };
      props.setProperty('MATLISTA', JSON.stringify(sparad));
      cache.remove('matlista:fel');
    } catch (e) {
      console.error('matlista: ' + e);
      cache.put('matlista:fel', '1', 21600);
    }
  }
  var dagar = (sparad && sparad.dagar) || {};
  return {
    dagar: Object.keys(dagar).filter(function (d) { return d >= idag; }).sort().map(function (d) { return { d: d, ratter: dagar[d] }; }),
    fel: cache.get('matlista:fel') ? 'Menysidan svarar inte' : null
  };
}
