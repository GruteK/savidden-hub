/**
 * Solprognos från Open-Meteo (Niklas 2026-12-27, avdelningen Experiment). Bara läsning, ingen nyckel, gratis för privat bruk.
 * Gränsen räknas per ip-adress och Apps Script delar adresser med andra, så ibland är den redan slut. Därför hämtas prognosen
 * högst var tredje timme, och i lagret räcker den senaste i sex. Läget skickas avrundat till en decimal, vädermodellen är ändå grövre än så.
 *
 * Svar: { t, dagar: [{ d, mj, solH, kwh }], underlag } för i dag och sex dagar framåt, eller { saknarPlats: true }.
 * mj = solstrålningen mot marken i MJ/m², solH = soltimmar, kwh = vad solcellsinstallationen väntas ge.
 * kwh räknas ur vad den faktiskt gett per MJ de senaste 30 dagarna, så lutning, skugga och snö är med utan att någon
 * behöver mata in dem. Med färre än sju dagars underlag är kwh null. underlag = antalet dagar.
 */
var SOLPROGNOS_CACHE_ = ['solprognos1'];

function apiSolprognos_() {
  return senasteOk_('solprognos1', 10800, function () {
    var p = hemPlats_();
    if (!p) return { saknarPlats: true, dagar: [] };
    var svar = fetchJson_('https://api.open-meteo.com/v1/forecast?latitude=' + p.lat.toFixed(1) + '&longitude=' + p.lon.toFixed(1) +
      '&daily=shortwave_radiation_sum,sunshine_duration&timezone=Europe%2FStockholm&past_days=30&forecast_days=7', { method: 'get' }, 'Open-Meteo');
    var d = svar && svar.daily;
    if (!d || !Array.isArray(d.time) || !Array.isArray(d.shortwave_radiation_sum)) throw sourceError_('Open-Meteo', 'bad_response', 'svarade utan prognos');
    var idag = Utilities.formatDate(new Date(), 'Europe/Stockholm', 'yyyy-MM-dd');
    var alla = d.time.map(function (dag, i) {
      var h = (d.sunshine_duration || [])[i];
      return { d: dag, mj: d.shortwave_radiation_sum[i], solH: h == null ? null : roundTo_(h / 3600, 1) };
    }).filter(function (x) { return typeof x.mj === 'number'; });
    var u = solUtbyte_(alla.filter(function (x) { return x.d < idag; }));
    return {
      dagar: alla.filter(function (x) { return x.d >= idag; }).map(function (x) {
        return { d: x.d, mj: roundTo_(x.mj, 1), solH: x.solH, kwh: u.perMj === null ? null : roundTo_(x.mj * u.perMj, 1) };
      }),
      underlag: u.dagar
    };
  });
}

/** Installationens kWh per MJ/m² över de gångna dagarna. */
function solUtbyte_(gangna) {
  var sol = {}, kwh = 0, mj = 0, n = 0;
  gangna.map(function (x) { return x.d.slice(0, 7); }).filter(function (m, i, a) { return a.indexOf(m) === i; }).forEach(function (m) {
    var part = readPart_('daily/' + m);
    ((part && part.rows) || []).forEach(function (r) { if (r.solar !== null && r.solar !== undefined) sol[r.date] = Number(r.solar); });
  });
  gangna.forEach(function (x) { if (sol[x.d] >= 0) { kwh += sol[x.d]; mj += x.mj; n++; } });
  return { perMj: n >= 7 && mj > 0 ? kwh / mj : null, dagar: n };
}
