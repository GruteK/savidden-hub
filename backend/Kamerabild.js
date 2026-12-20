/**
 * Förhandsbilder för kamerorna (Niklas 2026-12-20). Smart Life ger ingen stillbild och Apps Script kan inte
 * plocka bilder ur video, så plattan (GK Launcher) tar en bild ur livebilden och laddar upp den hit.
 *
 *  - kameraBildUpp (feednyckel, POST från plattan): { id, jpeg: base64, at? }. Bara kameror i NEDIS_KAMEROR,
 *    bara JPEG (FF D8 FF), högst ~300 kB, högst 120 uppladdningar i timmen. Skriver bara data/kameror/<id>.b64.
 *  - kameraBild (inloggad ägare): { id } -> { id, at, dataUrl } eller { id, at: null } om ingen bild finns.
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
