/**
 * Pollenprognosen (Niklas 2026-12-27, avdelningen Experiment) från Palynologiska laboratoriet, Naturhistoriska riksmuseet. Bara läsning, ingen nyckel.
 * Villkor: källan ska anges, och prognosens text och värden får inte ändras (CC BY-ND 4.0). Texten skickas därför vidare orörd.
 * Närmaste mätstation räknas ut här med hemmets läge (Plats.js). Läget skickas inte till källan.
 *
 * Svar: { t, station, text, slut (säsongen är över), dagar: [{ d, pollen: [{ namn, niva, ord }] }] }, eller { saknarPlats }.
 * niva: 0 (inga halter) till 7 (mycket höga). ord är källans egen benämning.
 */
var POLLEN_API_ = 'https://api.pollenrapporten.se/v1/';
var POLLEN_CACHE_ = ['pollen1'];

function apiPollen_() {
  return senasteOk_('pollen1', 7200, function () {
    var hem = hemPlats_();
    if (!hem) return { saknarPlats: true };
    // Stationerna och namnen ändras nästan aldrig
    var l = cached_('pollen:listor', 21600, function () {
      return {
        stationer: pollenHamta_('regions').filter(function (r) { return r.latitude && r.longitude; }).map(function (r) { return { id: r.id, namn: r.name, lat: Number(r.latitude), lon: Number(r.longitude) }; }),
        sorter: pollenHamta_('pollen-types').map(function (p) { return [p.id, p.name]; }),
        nivaer: pollenHamta_('pollen-level-definitions').map(function (n) { return [n.level, n.name]; })
      };
    });
    if (!l.stationer.length) throw sourceError_('Pollenrapporten', 'no_data', 'har inga mätstationer');
    var bort = function (s) { var x = (s.lon - hem.lon) * Math.cos(hem.lat * Math.PI / 180), y = s.lat - hem.lat; return x * x + y * y; };
    var st = l.stationer.reduce(function (a, b) { return bort(b) < bort(a) ? b : a; });
    var prognos = pollenHamta_('forecasts?region_id=' + encodeURIComponent(st.id) + '&current=true')
      .sort(function (a, b) { return String(b.startDate).localeCompare(String(a.startDate)); })[0];
    if (!prognos) return { station: st.namn, text: '', slut: true, dagar: [] };
    var namn = {}, ord = {}, dagar = {};
    l.sorter.forEach(function (x) { namn[x[0]] = x[1]; });
    l.nivaer.forEach(function (x) { ord[x[0]] = x[1]; });
    (prognos.levelSeries || []).forEach(function (x) {
      var d = String(x.time).slice(0, 10);
      (dagar[d] = dagar[d] || []).push({ namn: namn[x.pollenId] || 'Okänd sort', niva: x.level, ord: ord[x.level] || String(x.level) });
    });
    return {
      station: st.namn, text: String(prognos.text || ''), slut: !!prognos.isEndOfSeason,
      dagar: Object.keys(dagar).sort().map(function (d) { return { d: d, pollen: dagar[d].sort(function (a, b) { return b.niva - a.niva; }) }; })
    };
  });
}

function pollenHamta_(vad) {
  var svar = fetchJson_(POLLEN_API_ + vad, { method: 'get', headers: { Accept: 'application/json' } }, 'Pollenrapporten');
  if (!svar || !Array.isArray(svar.items)) throw sourceError_('Pollenrapporten', 'bad_response', 'svarade inte med en lista');
  return svar.items;
}
