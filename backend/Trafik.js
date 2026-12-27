/**
 * Trafikverkets öppna API (Niklas 2026-12-27, avdelningen Experiment): olyckor, hinder, vägarbeten och väglag runt hemmet.
 * Bara läsning. Kräver en egen gratis nyckel, TRAFIKVERKET_NYCKEL, som ägaren lägger in under Inställningar.
 *
 * Svar: { t, konfigurerad, radie, handelser: [...], vaglag: [...], resor: [...], delfel }, närmast eller värst först.
 * resor: nästa resa till eller från jobbet per person ur TRAFIK_RESOR (trafikResor_), med det av ovanstående som ligger på sträckan.
 * Utan nyckel { konfigurerad: false }, utan känt läge { konfigurerad: true, saknarPlats: true }.
 * Svaret innehåller avstånd men aldrig hemmets eller jobbens lägen, och Trafikverket får bara en ruta på kartan att svara för.
 * Restid finns inte i deras data för vägarna här, så den visas inte.
 */
var TRAFIK_URL_ = 'https://api.trafikinfo.trafikverket.se/v2/data.json';
var TRAFIK_CACHE_ = ['trafik1'];

/* Trafikverket stänger gamla versioner och byter namnrymd ibland (Situation 1.5 togs bort hösten 2026). Den första som
 * svarar används och kommer ihåg till nästa gång. */
var TRAFIK_FRAGOR_ = {
  Situation: [['Road.TrafficInfo', '1.6', 'Deviation.Geometry.Point.WGS84'], ['Road.TrafficInfo', '1.6', 'Deviation.Geometry.WGS84'],
    ['', '1.5', 'Deviation.Geometry.Point.WGS84'], ['', '1.4', 'Deviation.Geometry.WGS84']],
  RoadCondition: [['Road.TrafficInfo', '1.3', 'Geometry.WGS84'], ['Road.TrafficInfo', '1.2', 'Geometry.WGS84'], ['', '1.2', 'Geometry.WGS84']]
};

function trafikRadie_() { return settingNum_('TRAFIK_RADIE_KM', 30, 5, 150); }

function apiTrafik_() {
  if (!prop_('TRAFIKVERKET_NYCKEL')) return { konfigurerad: false };
  return senasteOk_('trafik1', 300, function () {
    var p = hemPlats_(), radie = trafikRadie_();
    if (!p) return { konfigurerad: true, saknarPlats: true };
    var ut = { konfigurerad: true, radie: radie, handelser: null, vaglag: null, resor: [], delfel: null }, fel = null;
    var resor = trafikResor_(), ruta = trafikRuta_(p, radie, resor), h = null, v = null;
    try { h = trafikHandelser_(trafikFraga_('Situation', ruta)); } catch (e) { fel = e; }
    // En avvisad nyckel gäller båda frågorna
    if (!(fel && fel.code === 'auth')) {
      try { v = trafikVaglag_(trafikFraga_('RoadCondition', ruta)); } catch (e) { fel = fel || e; }
    }
    if (!h && !v) throw fel;
    if (fel) ut.delfel = errorInfo_(fel).msg;
    var hemma = function (lista) {
      return lista && lista.map(function (x) { return trafikUt_(x, trafikNarmast_(x.punkter, p, p)); })
        .filter(function (x) { return x.km <= radie; }).sort(trafikOrdning_).slice(0, 40);
    };
    // Det som börjar senare än om en vecka visas inte
    ut.handelser = hemma(h && h.filter(function (x) { return !x.start || x.start < Date.now() + 7 * 86400000; }));
    ut.vaglag = hemma(v);
    ut.resor = resor.map(function (r) {
      var tid = trafikNastaResa_(r), pa = function (lista) {
        return lista && lista.filter(function (x) { return trafikPaVagen_(x, p, r); })
          .map(function (x) { return trafikUt_(x, trafikNarmast_(x.punkter, p, p)); }).sort(trafikOrdning_).slice(0, 20);
      };
      if (!tid || tid.fel) return { namn: r.namn, resa: null, fel: tid ? tid.fel : null };
      return {
        namn: r.namn, resa: tid.resa, kl: tid.kl, fran: tid.fran, till: tid.till, vagar: r.vagar,
        handelser: pa(h && h.filter(function (x) { return (!x.start || x.start <= tid.till) && (!x.slut || x.slut >= tid.fran); })), vaglag: pa(v)
      };
    });
    return ut;
  });
}

/* ---------- Till och från jobbet ---------- */

/**
 * TRAFIK_RESOR, en resa per person med semikolon emellan: "Namn 07:00-16:00 lat,lon väg 1 2". Tiderna är när arbetet börjar och
 * slutar, måndag till fredag. Står det "kalender" i stället för tider gäller passen i kalendern som hubben redan läser åt
 * telefonerna (Kalender.js). Vägnumren får utelämnas. Läget är orten där jobbet ligger, det räcker eftersom bara de
 * allmänna vägarna finns med.
 */
var TRAFIK_RESA_RE_ = /^([A-Za-zÅÄÖåäöé -]{1,30}?)\s+(?:((?:[01]\d|2[0-3]):[0-5]\d)\s*-\s*((?:[01]\d|2[0-3]):[0-5]\d)|kalender)\s+((?:5[5-9]|6\d)(?:\.\d+)?)\s*,\s*((?:1\d|2[0-4])(?:\.\d+)?)(?:\s+väg((?:[\s,]+E?\d{1,4})+))?$/i;
function trafikResor_() {
  return prop_('TRAFIK_RESOR').split(';').map(function (del) {
    var m = TRAFIK_RESA_RE_.exec(del.trim());
    return m && { namn: m[1].trim(), start: m[2] || null, slut: m[3] || null, lat: Number(m[4]), lon: Number(m[5]), vagar: (m[6] || '').toUpperCase().split(/[\s,]+/).filter(Boolean) };
  }).filter(Boolean);
}

/** Arbetspassen från i går till i morgon: [{ b, e }]. null när kalendern saknas. Ur kalendern används bara start och slut. */
function trafikPass_(r) {
  var nu = Date.now();
  if (!r.start) {
    var kal = feedKalender_();
    if (!kal || !kal.kalendrar.length) return null;
    return kal.kalendrar[0].handelser.filter(function (h) { return !h.h && h.e > h.b; }).map(function (h) { return { b: h.b, e: h.e }; });
  }
  return [-1, 0, 1].map(function (n) {
    var d = Utilities.formatDate(new Date(nu + n * 86400000), KALENDER_TZ_, 'yyyy-MM-dd').split('-').map(Number);
    var kl = function (t, plus) { return kalVerklig_(Date.UTC(d[0], d[1] - 1, d[2] + plus, Number(t.slice(0, 2)), Number(t.slice(3))), KALENDER_TZ_); };
    var dag = new Date(Date.UTC(d[0], d[1] - 1, d[2])).getUTCDay();
    return dag === 0 || dag === 6 ? null : { b: kl(r.start, 0), e: kl(r.slut, r.slut > r.start ? 0 : 1) };
  }).filter(Boolean);
}

/**
 * Nästa resa inom 14 timmar: { resa: 'dit' | 'hem', kl, fran, till }. Dit räknas som en och en halv timme före passet, hem som
 * lika länge efter. null när ingen resa är nära, alltså på lediga dagar.
 */
function trafikNastaResa_(r) {
  var nu = Date.now(), runt = 90 * 60000, pass = trafikPass_(r);
  if (!pass) return { fel: 'kalender' };
  return pass.reduce(function (a, p) {
    return a.concat({ resa: 'dit', kl: p.b, fran: p.b - runt, till: p.b }, { resa: 'hem', kl: p.e, fran: p.e, till: p.e + runt });
  }, []).filter(function (x) { return x.till > nu && x.fran - nu < 14 * 3600000; }).sort(function (a, b) { return a.fran - b.fran; })[0] || null;
}

/** Ligger det på vägen? Rätt vägnummer nära sträckan, eller alldeles intill den när vägnumret är okänt eller inte angivet. */
function trafikPaVagen_(x, hem, resa) {
  var km = trafikNarmast_(x.punkter, hem, resa), nr = (x.vag.match(/E?\s?\d+/i) || [''])[0].replace(/\s/, '').toUpperCase();
  if (!resa.vagar.length) return km <= 5;
  return nr ? resa.vagar.indexOf(nr) >= 0 && km <= 12 : km <= 3;
}

/** Rutan på kartan som täcker avståndet runt hemmet och vägen till jobben. */
function trafikRuta_(p, radie, resor) {
  var dLat = radie / 111, dLon = dLat / Math.cos(p.lat * Math.PI / 180), alla = [p.lat - dLat, p.lat + dLat], lon = [p.lon - dLon, p.lon + dLon];
  resor.forEach(function (r) { alla.push(r.lat - 0.05, r.lat + 0.05); lon.push(r.lon - 0.1, r.lon + 0.1); });
  var horn = function (f) { return f.apply(null, lon).toFixed(2) + ' ' + f.apply(null, alla).toFixed(2); };
  return horn(Math.min) + ', ' + horn(Math.max);
}

function trafikFraga_(typ, ruta) {
  var props = PropertiesService.getScriptProperties(), minne = 'TRAFIK_FRAGA_' + typ, val = TRAFIK_FRAGOR_[typ];
  var forst = Number(props.getProperty(minne)) || 0, sist = null;
  var ordning = val.map(function (x, i) { return i; }).sort(function (a, b) { return (b === forst) - (a === forst) || a - b; });
  for (var n = 0; n < ordning.length; n++) {
    var i = ordning[n];
    try {
      var rader = trafikAnrop_(typ, val[i], ruta);
      if (i !== forst) props.setProperty(minne, String(i));
      return rader;
    } catch (e) {
      if (e.code !== 'version') throw e;
      sist = e;
    }
  }
  sist.code = 'bad_response';
  throw markFailure_(sist);
}

function trafikAnrop_(typ, val, ruta) {
  var xml = '<REQUEST><LOGIN authenticationkey="' + prop_('TRAFIKVERKET_NYCKEL', true).replace(/[^\w-]/g, '') + '"/>' +
    '<QUERY objecttype="' + typ + '"' + (val[0] ? ' namespace="' + val[0] + '"' : '') + ' schemaversion="' + val[1] + '" limit="500">' +
    '<FILTER><WITHIN name="' + val[2] + '" shape="box" value="' + ruta + '"/></FILTER></QUERY></REQUEST>';
  // graphql: svar med status 400 läses också, felet står i dem
  var json = fetchJson_(TRAFIK_URL_, { method: 'post', contentType: 'text/xml', payload: xml, graphql: true }, 'Trafikverket');
  var res = json && json.RESPONSE && json.RESPONSE.RESULT && json.RESPONSE.RESULT[0];
  if (!res) throw markFailure_(sourceError_('Trafikverket', 'bad_response', 'svarade utan resultat'));
  if (res.ERROR) {
    var text = String(res.ERROR.MESSAGE || 'okänt fel').slice(0, 160);
    if (res.ERROR.SOURCE === 'Security' || /authentication/i.test(text)) throw markFailure_(sourceError_('Trafikverket', 'auth', 'godkänner inte nyckeln'));
    throw sourceError_('Trafikverket', 'version', text);
  }
  return res[typ] || [];
}

/** Alla punkter i en geometri, POINT eller LINESTRING i WGS84. */
function trafikPunkter_(geo) {
  var ut = [], sok = function (g) {
    if (!g) return;
    if (typeof g === 'object') { Object.keys(g).forEach(function (k) { if (!/sweref/i.test(k)) sok(g[k]); }); return; }
    var re = /(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, m;
    while ((m = re.exec(String(g)))) {
      // I Sverige är latituden alltid det större talet, oavsett i vilken ordning de står
      var a = Number(m[1]), b = Number(m[2]);
      ut.push({ lat: Math.max(a, b), lon: Math.min(a, b) });
    }
  };
  sok(geo);
  return ut;
}

/** Kortaste avståndet i km från någon av punkterna till sträckan a–b (samma läge två gånger = till den platsen). */
function trafikNarmast_(punkter, a, b) {
  var kx = 111.2 * Math.cos(a.lat * Math.PI / 180), bx = (b.lon - a.lon) * kx, by = (b.lat - a.lat) * 111.2, l2 = bx * bx + by * by, min = Infinity;
  punkter.forEach(function (p) {
    var x = (p.lon - a.lon) * kx, y = (p.lat - a.lat) * 111.2, t = l2 ? Math.max(0, Math.min(1, (x * bx + y * by) / l2)) : 0;
    min = Math.min(min, Math.sqrt(Math.pow(x - t * bx, 2) + Math.pow(y - t * by, 2)));
  });
  return min;
}

/** Posten som den skickas till webbsidan: utan punkter, med avståndet från hemmet. */
function trafikUt_(x, km) {
  var ut = {};
  Object.keys(x).forEach(function (k) { if (k !== 'punkter') ut[k] = x[k]; });
  ut.km = Math.round(km);
  return ut;
}
/** Mest påverkan först (händelser 1–5, väglag 1–4), sedan närmast. */
function trafikOrdning_(a, b) { return (b.grad || b.kod || 0) - (a.grad || a.kod || 0) || a.km - b.km; }

function trafikText_(x) { return Array.isArray(x) ? x.map(trafikText_).filter(Boolean).join(', ') : nyheterText_(x == null ? '' : x); }

function trafikHandelser_(situationer) {
  var nu = Date.now(), ut = [];
  situationer.forEach(function (s) {
    if (s.Deleted) return;
    [].concat(s.Deviation || []).forEach(function (d) {
      var punkter = trafikPunkter_(d.Geometry), slut = d.ValidUntilFurtherNotice ? null : Date.parse(d.EndTime) || null;
      if (!punkter.length || d.Suspended || (slut && slut < nu)) return;
      ut.push({
        id: String(d.Id || s.Id || ''), typ: trafikText_(d.MessageType) || 'Trafikmeddelande',
        rubrik: trafikText_(d.Header) || trafikText_(d.MessageCode) || trafikText_(d.MessageType) || 'Trafikmeddelande',
        text: trafikText_(d.Message).slice(0, 300), plats: trafikText_(d.LocationDescriptor).slice(0, 200),
        vag: trafikText_(d.RoadNumber), grad: Number(d.SeverityCode) || 0, gradText: trafikText_(d.SeverityText),
        start: Date.parse(d.StartTime) || null, slut: slut, punkter: punkter
      });
    });
  });
  return ut;
}

function trafikVaglag_(rader) {
  var nu = Date.now();
  return rader.filter(function (r) { return !r.Deleted && !(Date.parse(r.EndTime) < nu); }).map(function (r) {
    return {
      id: String(r.Id || ''), vag: trafikText_(r.RoadNumber), plats: trafikText_(r.LocationText).slice(0, 200),
      kod: Number(r.ConditionCode) || 0, text: trafikText_(r.ConditionText), info: trafikText_(r.ConditionInfo), orsak: trafikText_(r.Cause),
      varning: trafikText_(r.Warning), punkter: trafikPunkter_(r.Geometry)
    };
  }).filter(function (r) { return r.punkter.length; });
}
