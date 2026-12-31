/**
 * Styra musiken på plattan från telefonen (Niklas 2026-12-31): här hittar familjens launchers varandra, action "musik".
 *
 * Styrningen går aldrig genom hubben. Telefonen pratar direkt med plattan över wifi hemma (launcherns sync/MusikHem.kt). Hubben talar bara om
 * plattans adress på det egna nätet och nyckeln som båda krypterar med. Vad som spelas skickas aldrig hit.
 *
 * data/delat/musik.json: { v, enheter: { enhetens id: { n: namn, a: adress på hemmets nät, p: port, k: nyckel, t: senast ändrad } } }
 */
var MUSIK_MAX_ = 6, MUSIK_GLOM_MS_ = 180 * 86400000;

/**
 * params: { enhet, gor: 'las' | 'satt' | 'bort', namn, adress, port, nyckel }. satt = enheten går att styra och finns på adressen.
 * Svarar med ämnets nummer och de andra enheterna som går att styra: { v, enheter: [{ id, namn, adress, port, nyckel }] }.
 */
function feedMusik_(params, enhet) {
  params = params && typeof params === 'object' ? params : {};
  var id = delatEnhetId_(params, enhet), gor = String(params.gor || 'las'), o;
  if (gor === 'las') o = delatLas_('musik');
  else if (gor === 'satt') {
    var ny = { n: musikNamn_(params.namn), a: String(params.adress || ''), p: Number(params.port), k: String(params.nyckel || '') };
    // Bara adresser på ett eget nät, så att ingen telefon kan luras att ansluta ut på internet
    if (!/^(10\.\d{1,3}|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}$/.test(ny.a)) throw httpError_(400, 'Ogiltig adress');
    if (!(ny.p >= 1024 && ny.p <= 65535 && ny.p % 1 === 0)) throw httpError_(400, 'Ogiltig port');
    if (!/^[0-9a-f]{64}$/.test(ny.k)) throw httpError_(400, 'Ogiltig nyckel');
    o = delatAndra_('musik', id, function (d) {
      var e = d.enheter = d.enheter || {}, har = e[id];
      if (har && har.n === ny.n && har.a === ny.a && har.p === ny.p && har.k === ny.k) return false;
      Object.keys(e).forEach(function (x) { if (Date.now() - e[x].t > MUSIK_GLOM_MS_) delete e[x]; });
      if (!e[id] && Object.keys(e).length >= MUSIK_MAX_) throw httpError_(400, 'För många enheter');
      ny.t = Date.now();
      e[id] = ny;
    }, true);
  } else if (gor === 'bort') {
    o = delatAndra_('musik', id, function (d) {
      if (!d.enheter || !d.enheter[id]) return false;
      delete d.enheter[id];
    }, true);
  } else throw httpError_(400, 'Okänd åtgärd');
  var alla = o.enheter || {};
  return { v: Number(o.v) || 0, enheter: Object.keys(alla).filter(function (x) { return x !== id; }).map(function (x) {
    return { id: x, namn: alla[x].n, adress: alla[x].a, port: alla[x].p, nyckel: alla[x].k };
  }) };
}

function musikNamn_(v) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]+/g, ' ').trim().slice(0, 40) || 'Plattan';
}
