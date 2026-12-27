/**
 * Krisinformation.se (Niklas 2026-12-27, avdelningen Experiment): VMA och krisnyheter från myndigheternas öppna API.
 * Bara läsning, ingen nyckel. Hämtningen är skild från korten: åtgärden "kris" ger samma svar vart korten än flyttas.
 *
 * Svar: { t, lan, vma: [post], nyheter: [post] }, nyast först.
 * post: { id, rubrik, text, t, lan: [namn], nara, lank }. nara = gäller hela landet eller hemmets län (Plats.js).
 */
var KRIS_API_ = 'https://api.krisinformation.se/v3/';
var KRIS_CACHE_ = ['kris1'];
var KRIS_LAN_ = { stockholms: '01', uppsala: '03', 'södermanlands': '04', 'östergötlands': '05', 'jönköpings': '06', kronobergs: '07', kalmar: '08',
  gotlands: '09', blekinge: '10', 'skåne': '12', hallands: '13', 'västra götalands': '14', 'värmlands': '17', 'örebro': '18', 'västmanlands': '19',
  dalarnas: '20', 'gävleborgs': '21', 'västernorrlands': '22', 'jämtlands': '23', 'västerbottens': '24', norrbottens: '25' };

function apiKris_() {
  return senasteOk_('kris1', 300, function () {
    var lan = null;
    try { lan = hemLan_(); } catch (e) { /* utan län visas allt som övriga landet */ }
    var kod = lan && KRIS_LAN_[lan.toLowerCase().replace(/ län$/, '')];
    // Källan ger var för sig det som gäller hela landet, alla län och ett visst län. Det egna länet frågas för sig, så att ett
    // meddelande som bara nämner en kommun ändå räknas som nära.
    var hamta = function (del) {
      var ut = {};
      [['', false], ['allCounties=true', false]].concat(kod ? [['counties=' + kod, true]] : []).forEach(function (x) {
        var svar = fetchJson_(KRIS_API_ + del + (x[0] ? (del.indexOf('?') < 0 ? '?' : '&') + x[0] : ''), { method: 'get', headers: { Accept: 'application/json' } }, 'Krisinformation');
        if (!Array.isArray(svar)) throw sourceError_('Krisinformation', 'bad_response', 'svarade inte med en lista');
        svar.forEach(function (rad) {
          var p = krisPost_(rad, lan);
          if (!p) return;
          if (!ut[p.id]) ut[p.id] = p;
          if (x[1]) ut[p.id].nara = true;
        });
      });
      return Object.keys(ut).map(function (id) { return ut[id]; }).sort(function (a, b) { return (b.t || 0) - (a.t || 0); });
    };
    return { lan: lan, vma: hamta('vmas'), nyheter: hamta('news?days=30&numberOfNewsArticles=20').slice(0, 20) };
  });
}

/** null för testmeddelanden. Fältnamnen läses utan hänsyn till stor eller liten bokstav, källan har bytt (2026). */
function krisPost_(rad, lan) {
  var liten = function (o) { var ut = {}; Object.keys(o || {}).forEach(function (k) { ut[k.toLowerCase()] = o[k]; }); return ut; };
  var p = liten(rad), omr = [].concat(p.area || p.areas || []).map(liten).filter(function (a) { return a.description; });
  if (p.istest || p.istestvma) return null;
  var hela = !omr.length || omr.some(function (a) { return a.type === 'Country' || /^(hela )?sverige$/i.test(a.description); });
  var text = nyheterText_(p.preamble || p.bodytext), rubrik = nyheterText_(p.headline || p.pushmessage || p.shortmessage) || 'Viktigt meddelande till allmänheten';
  return {
    id: String(p.identifier || rubrik),
    rubrik: rubrik.slice(0, 200),
    text: text.length > 280 ? text.slice(0, 277).replace(/\s+\S*$/, '') + ' …' : text,
    t: Date.parse(p.changeddate || p.updated || p.published) || null,
    lan: hela ? [] : omr.map(function (a) { return String(a.description); }).slice(0, 21),
    nara: hela || !!lan && omr.some(function (a) { return a.description.toLowerCase() === lan.toLowerCase(); }),
    lank: /^https:\/\//.test(p.web || '') ? p.web : null
  };
}
