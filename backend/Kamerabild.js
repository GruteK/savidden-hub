/**
 * Förhandsbilder för kamerorna (Niklas 2026-12-20). Smart Life ger ingen stillbild och Apps Script kan inte
 * plocka bilder ur video, så plattan (GK Launcher) tar en bild ur livebilden och laddar upp den hit.
 *
 *  - kameraBildUpp (feednyckel, POST från plattan): { id, jpeg: base64, at? }. Bara kameror i NEDIS_KAMEROR,
 *    bara JPEG (FF D8 FF), högst ~300 kB, högst 120 uppladdningar i timmen. Skriver bara data/kameror/<id>.b64.
 *  - kameraBild (ägaren och Jessi, se farSeKameror_): { id } -> { id, at, dataUrl } eller { id, at: null } om ingen bild finns.
 * Stäng av uppladdningen med Script Property FEED_KAMERABILD=0.
 */

var KAMERABILD_MAX_B64_ = 420000;

function feedKameraBildUpp_(params) {
  if ((prop_('FEED_KAMERABILD') || '1') !== '1') throw httpError_(403, 'Kamerabilder från launchern är avstängda (FEED_KAMERABILD)');
  params = params && typeof params === 'object' ? params : {};
  var id = String(params.id || '');
  if (!/^[A-Za-z0-9]{6,40}$/.test(id)) throw httpError_(400, 'Ogiltigt kamera-id');
  if (nedisKamerorLista_().indexOf(id) === -1) throw httpError_(403, 'Kameran är inte ikryssad (NEDIS_KAMEROR)');
  var b64 = String(params.jpeg || '').replace(/^data:image\/jpeg;base64,/, '');
  if (!b64 || b64.length > KAMERABILD_MAX_B64_ || !/^[A-Za-z0-9+/=\s]+$/.test(b64)) throw httpError_(400, 'Bilden saknas eller är för stor');
  var bytes;
  try { bytes = Utilities.base64Decode(b64); } catch (e) { throw httpError_(400, 'Bilden är inte base64'); }
  if (bytes.length < 1000 || (bytes[0] & 0xff) !== 0xff || (bytes[1] & 0xff) !== 0xd8 || (bytes[2] & 0xff) !== 0xff) {
    throw httpError_(400, 'Bilden är inte en JPEG');
  }
  var at = Date.parse(params.at) || Date.now();
  if (at > Date.now() + 120000) at = Date.now();
  // Sparas som base64-text (<id>.b64) så att samma fil kan skrivas över med setContent: inga nya filer i papperskorgen.
  var folder = dataFolder_('kameror');
  var name = id + '.b64';
  var text = Utilities.base64Encode(bytes);
  var it = folder.getFilesByName(name);
  var file = it.hasNext() ? it.next() : null;
  if (file) file.setContent(text); else file = folder.createFile(name, text, 'text/plain');
  file.setDescription(new Date(at).toISOString());
  CacheService.getScriptCache().remove('kamerabild:' + id);
  return { ok: true, at: new Date(at).toISOString(), bytes: bytes.length };
}

/** Bilderna från kamerorna hemma: ägaren, och Jessi (Niklas 2026-12-29). Bara att se på, valen av kameror är fortfarande ägarens. */
function farSeKameror_(session) { return !!session && lappVem_(session) !== null; }
function requireKameror_(session) {
  if (!farSeKameror_(session)) throw httpError_(403, 'Bara Niklas och Jessi kan se kamerorna');
}

function apiKameraBild_(params) {
  var id = String((params && params.id) || '');
  if (!/^[A-Za-z0-9]{6,40}$/.test(id)) throw httpError_(400, 'Ogiltigt kamera-id');
  if (nedisKamerorLista_().indexOf(id) === -1) throw httpError_(403, 'Kameran är inte ikryssad (NEDIS_KAMEROR)');
  var cache = CacheService.getScriptCache();
  var hit = cache.get('kamerabild:' + id);
  if (hit) return JSON.parse(hit);
  var it = dataFolder_('kameror').getFilesByName(id + '.b64');
  if (!it.hasNext()) return { id: id, at: null };
  var file = it.next();
  var out = {
    id: id,
    at: file.getDescription() || file.getLastUpdated().toISOString(),
    dataUrl: 'data:image/jpeg;base64,' + file.getBlob().getDataAsString()
  };
  var s = JSON.stringify(out);
  if (s.length < 95000) cache.put('kamerabild:' + id, s, 300);
  return out;
}

/**
 * Kortet "Andra kameror" (Niklas 2026-12-25): stillbilder från andra ställen, t.ex. Trafikverkets kamera vid
 * Bagghusbron. Här sparas bara namn och bildadress (Script Property WEBBKAMEROR); webbläsaren hämtar bilden direkt
 * från källan. Alla inloggade ser listan, bara ägaren ändrar den.
 * Utomstående kameror har alltid id "webb:<namn>" (samma som i GK Launcher). De egna kommer från Smart Life (Nedis.js)
 * och ligger aldrig i den här listan, så att utomstående kan visas på en enhet som inte får se de egna.
 */
// Trafikverkets öppna väg- och väglagskameror i Norrtälje kommun (Niklas 2026-12-25)
var WEBBKAMEROR_BAS_ = 'https://api.trafikinfo.trafikverket.se/v2/Images/data/road.infrastructure.camera/';
var WEBBKAMEROR_FORVAL_ = [
  ['bagghusbron', 'Bagghusbron', 'TrafficFlowCamera_39635842'],
  ['vaddo', 'Väddö', 'RoadConditionCamera_VViS_239_K1'],
  ['sono', 'Sonö', 'RoadConditionCamera_VViS_238_K1'],
  ['sattra', 'Sättra', 'RoadConditionCamera_VViS_309_K1'],
  ['radmanso', 'Rådmansö', 'RoadConditionCamera_VViS_230_K1'],
  ['ledinge', 'Ledinge', 'RoadConditionCamera_VViS_257_K1']
].map(function (k) { return { id: 'webb:' + k[0], namn: k[1], url: WEBBKAMEROR_BAS_ + k[2] + '.jpg?type=fullsize' }; });
var WEBBKAMEROR_MAX_ = 20;

function apiWebbkameror_() {
  var sparat = null;
  try { sparat = JSON.parse(prop_('WEBBKAMEROR') || 'null'); } catch (e) { sparat = null; }
  // v80 sparade bara listan, och då fanns bara Bagghusbron från början
  if (Array.isArray(sparat)) sparat = { lista: sparat, kanda: ['webb:bagghusbron'] };
  if (!sparat || !Array.isArray(sparat.lista)) return { lista: WEBBKAMEROR_FORVAL_ };
  // Kameror som kommit till i förvalet efter att listan sparades läggs till sist. Borttagna kommer inte tillbaka.
  var kanda = sparat.kanda || [];
  return { lista: sparat.lista.concat(WEBBKAMEROR_FORVAL_.filter(function (f) {
    return kanda.indexOf(f.id) === -1 && !sparat.lista.some(function (k) { return k.id === f.id; });
  })) };
}

/** params: { lista: [{ id?, namn, url, dold? }] }. Ersätter hela listan. En ny kamera får id efter namnet, som sedan följer med. */
function apiSattWebbkameror_(params, session) {
  requireOwner_(session);
  var inn = params && params.lista;
  if (!Array.isArray(inn) || inn.length > WEBBKAMEROR_MAX_) throw httpError_(400, 'Ange en lista med högst ' + WEBBKAMEROR_MAX_ + ' kameror');
  var tagna = {};
  var lista = inn.map(function (k) {
    var namn = String(k && k.namn || '').trim(), url = String(k && k.url || '').trim();
    if (!namn || namn.length > 60) throw httpError_(400, 'Varje kamera behöver ett namn (högst 60 tecken)');
    if (url.length > 500 || !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(:\d+)?\/[^\s"'<>\\]*$/i.test(url)) throw httpError_(400, namn + ': adressen måste börja med https:// och gå till en bild');
    var id = String(k.id || '');
    if (!/^webb:[a-z0-9-]{1,60}$/.test(id) || tagna[id]) {
      var bas = 'webb:' + (namn.toLowerCase().replace(/[åä]/g, 'a').replace(/ö/g, 'o').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'kamera');
      id = bas;
      for (var n = 2; tagna[id] || inn.some(function (x) { return x !== k && x && x.id === id; }); n++) id = bas + '-' + n;
    }
    tagna[id] = true;
    var ut = { id: id, namn: namn, url: url };
    if (k.dold === true) ut.dold = true;
    return ut;
  });
  var text = JSON.stringify({ lista: lista, kanda: WEBBKAMEROR_FORVAL_.map(function (f) { return f.id; }) });
  if (text.length > 8000) throw httpError_(400, 'Listan är för lång');
  PropertiesService.getScriptProperties().setProperty('WEBBKAMEROR', text);
  logJob_('kameror', 'ÄNDRING', session.user + ': andra kameror = ' + (lista.map(function (k) { return k.namn; }).join(', ') || 'inga'));
  return { lista: lista };
}
