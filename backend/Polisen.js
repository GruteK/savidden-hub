/**
 * Polisens händelser i kommunen (Niklas 2026-12-27, avdelningen Experiment). Bara läsning, ingen nyckel.
 *
 * Polisens regler: minst 10 s mellan anropen, högst 60 i timmen, appen ska ange vem den är i User-Agent, och svarar adressen 404
 * ska den inte frågas igen. Därför inga omförsök, svaret sparas en kvart, och efter 404 frågas de inte på sex timmar.
 *
 * Svar: { t, kommun, dagar, handelser: [{ id, typ, text, nar, t, lank }] }, senast publicerad först. nar är Polisens egen tidsangivelse.
 */
var POLISEN_KOMMUN_ = 'Norrtälje';
var POLISEN_DAGAR_ = 30;
var POLISEN_CACHE_ = ['polisen1'];

function apiPolisen_() {
  var cache = CacheService.getScriptCache();
  // Två enheter samtidigt: den andra väntar på den förstas svar i stället för att fråga själv
  for (var i = 0; i < 10 && !cache.get('polisen1') && cache.get('polisen:fragad'); i++) Utilities.sleep(1000);
  return senasteOk_('polisen1', 900, function () {
    if (cache.get('polisen:404')) throw sourceError_('Polisen', 'unavailable', 'har flyttat eller stängt sin tjänst (404)');
    cache.put('polisen:fragad', '1', 10);
    var svar;
    try {
      svar = fetchJson_('https://polisen.se/api/events?locationname=' + encodeURIComponent(POLISEN_KOMMUN_),
        { method: 'get', headers: { Accept: 'application/json', 'User-Agent': 'SaviddenHub/1.0' }, forsok: 1 }, 'Polisen');
    } catch (e) {
      if (/svarade 404/.test(e && e.message)) cache.put('polisen:404', '1', 21600);
      throw e;
    }
    if (!Array.isArray(svar)) throw sourceError_('Polisen', 'bad_response', 'svarade inte med en lista');
    var fran = Date.now() - POLISEN_DAGAR_ * 864e5;
    return {
      kommun: POLISEN_KOMMUN_, dagar: POLISEN_DAGAR_,
      handelser: svar.map(polisenPost_).filter(function (p) { return p && p.t >= fran; }).sort(function (a, b) { return b.t - a.t; }).slice(0, 40)
    };
  });
}

/** Namnet är "23 december 17.10, Trafikolycka, personskada, Norrtälje". null när orten är en annan: hela länets händelser följer också med. */
function polisenPost_(p) {
  var delar = String(p && p.name || '').split(', ');
  if (delar.length < 3 || delar[delar.length - 1].trim() !== POLISEN_KOMMUN_) return null;
  var m = /^(\d{4}-\d\d-\d\d) (\d{1,2}):(\d\d):(\d\d) ([+-]\d\d:\d\d)$/.exec(p.datetime || '');
  if (!m) return null;
  return {
    id: String(p.id), typ: String(p.type || delar[1]), text: String(p.summary || ''), nar: delar[0],
    t: Date.parse(m[1] + 'T' + ('0' + m[2]).slice(-2) + ':' + m[3] + ':' + m[4] + m[5]),
    lank: /^\/[^/]/.test(p.url || '') ? 'https://polisen.se' + p.url : null
  };
}
