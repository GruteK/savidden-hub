/**
 * Google Home-högtalarna i Smarta hem (Niklas 2027-01-01): action "hogtalare".
 *
 * Hubben når inte hemnätet. Plattan gör det: den läser av högtalarna med Google Cast (launcherns sync/Hogtalare.kt) och lämnar läget här.
 * När någon tittar på kortet, eller ändrar något, höjs ämnets nummer i Delat.js så att plattan väcks. Ingen tittar = inget händer.
 * Adresserna på hemnätet skickas aldrig hit, bara namn, volym och vad som spelas.
 *
 * data/delat/hogtalare.json: { v, kom: [{ nr, id, g, v, t }] }. Läget ligger bara i cachen: { t, enheter: [...] }.
 */
var HOGT_LAGE_ = 'hogtalare:lage', HOGT_VACKT_ = 'hogtalare:vackt';
var HOGT_KOM_MS_ = 60000;      // ett kommando som plattan inte hämtat i tid gäller inte längre, så att ljudet aldrig ändras långt efteråt
var HOGT_FARSK_MS_ = 40000, HOGT_MAX_ = 20;

function hogtLage_() {
  var hit = CacheService.getScriptCache().get(HOGT_LAGE_);
  return hit ? JSON.parse(hit) : null;
}

function hogtText_(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]+/g, ' ').trim().slice(0, max); }

/** Webben. params: { gor: 'las' } eller { gor: 'styr', id, g: 'volym' | 'tyst' | 'paus' | 'spela', v }. Alla inloggade ser, bara ägaren styr. */
function apiHogtalare_(params, session) {
  if (params.gor !== 'styr') return hogtSe_();
  requireOwner_(session);
  return hogtStyr_(params);
}

/** Ett kommando till plattan. Den som anropar har redan kontrollerat att det är ägaren. */
function hogtStyr_(params) {
  var lage = hogtLage_(), cache = CacheService.getScriptCache(), nu = Date.now(), nr, g = String(params.g || ''), v = params.v, id = String(params.id || '');
  if (!lage || !lage.enheter.some(function (e) { return e.id === id; })) throw httpError_(404, 'Högtalaren syns inte just nu');
  if (g === 'volym') { v = Number(v); if (!(v >= 0 && v <= 100)) throw httpError_(400, 'Ogiltig volym'); v = Math.round(v); }
  else if (g === 'tyst') v = v === true;
  else if (g === 'paus' || g === 'spela') v = true;
  else throw httpError_(400, 'Okänd åtgärd');
  delatAndra_('hogtalare', '', function (d) {
    nr = (Number(d.v) || 0) + 1;
    // Bara det senaste av varje sort gäller, så att tre drag i följd blir en ändring
    d.kom = hogtKom_(d).filter(function (k) { return k.id !== id || hogtSort_(k.g) !== hogtSort_(g); }).concat({ nr: nr, id: id, g: g, v: v, t: nu }).slice(-HOGT_MAX_);
  });
  cache.put(HOGT_VACKT_, String(nu), 60);
  return { nr: nr };
}

/** Läget, och plattan väcks om det är gammalt. */
function hogtSe_() {
  var lage = hogtLage_(), cache = CacheService.getScriptCache(), nu = Date.now();
  if ((!lage || nu - lage.t > HOGT_FARSK_MS_) && !cache.get(HOGT_VACKT_)) {
    cache.put(HOGT_VACKT_, String(nu), 25);
    // lugn: ingen brådska, och Google sänker prioriteten för appar som väcks ofta utan att visa något
    delatAndra_('hogtalare', '', function (d) { d.kom = hogtKom_(d); }, true);
  }
  var alla = delatEnheter_();
  return {
    t: lage ? lage.t : 0, nr: lage ? lage.nr : 0, enheter: lage ? lage.enheter : [],
    platta: Object.keys(alla).some(function (x) { return alla[x].a.indexOf('hogtalare') >= 0; })
  };
}

function hogtSort_(g) { return g === 'spela' ? 'paus' : g; }
function hogtKom_(d) { return (d.kom || []).filter(function (k) { return Date.now() - k.t < HOGT_KOM_MS_; }); }

/**
 * Launchern. gor 'las': kommandona som väntar, { v, kom }. gor 'lage': { enheter, nr } efter avläsningen. Höjer aldrig numret:
 * plattans båda konton följer ämnet och skulle annars väcka varandra i all oändlighet.
 */
function feedHogtalare_(params) {
  params = params && typeof params === 'object' ? params : {};
  var d = delatLas_('hogtalare');
  if (params.gor === 'lage') {
    if (!Array.isArray(params.enheter)) throw httpError_(400, 'enheter saknas');
    var gammalt = hogtLage_(), lista = params.enheter.slice(0, HOGT_MAX_).map(function (e) {
      e = e && typeof e === 'object' ? e : {};
      return {
        id: hogtText_(e.id, 64), namn: hogtText_(e.namn, 60) || 'Högtalare', modell: hogtText_(e.modell, 60), grupp: e.grupp === true, uppe: e.uppe === true,
        volym: Math.max(0, Math.min(100, Math.round(Number(e.volym) || 0))), tyst: e.tyst === true,
        lage: ['spelar', 'paus'].indexOf(e.lage) >= 0 ? e.lage : '', app: hogtText_(e.app, 60), titel: hogtText_(e.titel, 120), artist: hogtText_(e.artist, 120), styrbar: e.styrbar === true
      };
    }).filter(function (e) { return /^[\w-]{8,64}$/.test(e.id); });
    // Det andra kontot på plattan kan ha läst av ett nyare kommando redan
    var nr = Number(params.nr) || 0;
    if (!gammalt || nr >= gammalt.nr) CacheService.getScriptCache().put(HOGT_LAGE_, JSON.stringify({ t: Date.now(), nr: nr, enheter: lista }), 21600);
  }
  return { v: Number(d.v) || 0, kom: hogtKom_(d).map(function (k) { return { nr: k.nr, id: k.id, g: k.g, v: k.v }; }) };
}
