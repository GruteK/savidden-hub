/**
 * Telefonappen Samtals inställningar från hubben (Niklas 2027-01-01): action "samtalval", sidan Samtal-appen i Mobilkontroll (web/samtalsida.js).
 *
 * Samtal har ingen INTERNET-rätt. Launchern på samma telefon bär över: den hämtar det som ska ändras, lämnar det till Samtal och skickar hit
 * hur inställningarna står efteråt. Telefonen har alltid rätt: här ligger bara ändringar som väntar, och en ändring på telefonen syns här.
 * Samtal beskriver själv sina inställningar (namn, text, värden), så att sidan alltid stämmer med versionen som är installerad.
 * Aldrig namn, nummer, listor eller samtal.
 *
 * data/delat/samtalval.json: { v, kom: [{ nr, e: enhet, id, v, t }], enheter: { enhet: { t, kod, klar, ratt, val: [...] } } }
 */
var SAMV_MAX_KOM_ = 60, SAMV_MAX_VAL_ = 40, SAMV_KOM_MS_ = 30 * 86400000, SAMV_GLOM_MS_ = 90 * 86400000;

function samvText_(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max); }
function samvKom_(d) { return (d.kom || []).filter(function (k) { return Date.now() - k.t < SAMV_KOM_MS_; }); }

/** Gäller värdet för inställningen? Svarar med värdet, eller undefined. */
function samvVarde_(i, v) {
  if (i.typ === 'av') return typeof v === 'boolean' ? v : undefined;
  if (i.typ === 'tal') return typeof v === 'number' && isFinite(v) && v >= i.min && v <= i.max ? Math.round(v) : undefined;
  return i.lista.some(function (x) { return x[0] === v; }) ? v : undefined;
}

/** En inställning som Samtal beskriver den, eller null om den inte går att läsa. */
function samvInst_(i) {
  i = i && typeof i === 'object' ? i : {};
  var ut = { id: samvText_(i.id, 40), grupp: samvText_(i.grupp, 40), namn: samvText_(i.namn, 60), text: samvText_(i.text, 200), typ: i.typ };
  if (!/^[a-z_]{2,40}$/.test(ut.id) || !ut.namn || ['av', 'tal', 'val'].indexOf(ut.typ) < 0) return null;
  if (ut.typ === 'tal') {
    ut.min = Math.round(Number(i.min)) || 0; ut.max = Math.round(Number(i.max)) || 0; ut.steg = Math.max(1, Math.round(Number(i.steg)) || 1); ut.enhet = samvText_(i.enhet, 10);
  }
  if (ut.typ === 'val') ut.lista = (Array.isArray(i.lista) ? i.lista : []).slice(0, 20).map(function (x) { return [samvText_(x && x[0], 40), samvText_(x && x[1], 60)]; });
  if (/^[a-z_]{2,40}$/.test(i.om || '')) ut.om = i.om;   // visas bara när den inställningen är på
  ut.v = samvVarde_(ut, i.v);
  return ut.v === undefined ? null : ut;
}

/** Hubbens sida, bara ägaren. { gor: 'las' } eller { gor: 'satt', enhet, id, v }. */
function apiSamtalval_(params, session) {
  requireOwner_(session);
  var d;
  if (params.gor === 'satt') {
    var enhet = String(params.enhet || ''), id = String(params.id || '');
    d = delatAndra_('samtalval', '', function (o) {
      var e = Object.prototype.hasOwnProperty.call(o.enheter || {}, enhet) ? o.enheter[enhet] : null;
      if (!e) throw httpError_(404, 'Telefonen har inte hört av sig från Samtal än');
      var i = e.val.filter(function (x) { return x.id === id; })[0], v = i ? samvVarde_(i, params.v) : undefined;
      if (v === undefined) throw httpError_(400, 'Inställningen finns inte i den versionen av Samtal');
      // Bara det senaste för varje inställning gäller
      o.kom = samvKom_(o).filter(function (k) { return k.e !== enhet || k.id !== id; }).concat({ nr: (Number(o.v) || 0) + 1, e: enhet, id: id, v: v, t: Date.now() }).slice(-SAMV_MAX_KOM_);
    });
  } else d = delatLas_('samtalval');
  var kom = samvKom_(d), ut = {};
  Object.keys(d.enheter || {}).forEach(function (k) {
    var e = d.enheter[k];
    ut[k] = { t: e.t, kod: e.kod, ratt: e.ratt, val: e.val, vantar: {} };
    kom.forEach(function (x) { if (x.e === k && x.nr > e.klar) ut[k].vantar[x.id] = x.v; });
  });
  return { enheter: ut };
}

/** Samtal läggs in helt ren på telefonen: ändringar som väntade på den gamla ska inte dyka upp i den nya. */
function samvRensa_(enhet) {
  if (samvKom_(delatLas_('samtalval')).some(function (k) { return k.e === enhet; })) delatAndra_('samtalval', enhet, function (o) { o.kom = samvKom_(o).filter(function (k) { return k.e !== enhet; }); }, true);
}

/**
 * Launchern (sync/SamtalSynk.kt) lämnar hur Samtal står: { enhet, andrat: { kod, klar: sista numret Samtal har utfört, ratt: { kontakter, logg, ring }, val } }.
 * Svaret är ändringarna som väntar på den telefonen, { v, kom: [{ nr, id, v }] }. När Samtal har utfört dem kommer ett nytt läge.
 */
function feedSamtalval_(params, enhet) {
  params = params && typeof params === 'object' ? params : {};
  var id = delatEnhetId_(params, enhet), d, l = params.andrat;   // det Samtal lämnade, oförändrat av launchern
  if (l && typeof l === 'object') {
    var val = (Array.isArray(l.val) ? l.val : []).slice(0, SAMV_MAX_VAL_).map(samvInst_).filter(Boolean), r = l.ratt || {};
    if (!val.length) throw httpError_(400, 'val saknas');
    var ny = { kod: Math.round(Number(l.kod)) || 0, klar: Math.round(Number(l.klar)) || 0, ratt: { kontakter: r.kontakter === true, logg: r.logg === true, ring: r.ring === true }, val: val };
    d = delatAndra_('samtalval', id, function (o) {
      var alla = o.enheter = o.enheter || {}, har = alla[id], nu = Date.now();
      if (har && ny.klar < har.klar) ny.klar = har.klar;   // ett försenat svar, eller appen är installerad om
      function bild(e) { return JSON.stringify([e.kod, e.klar, e.ratt, e.val]); }
      if (har && bild(har) === bild(ny)) return false;
      Object.keys(alla).forEach(function (k) { if (nu - alla[k].t > SAMV_GLOM_MS_) delete alla[k]; });
      ny.t = nu; alla[id] = ny;
      o.kom = samvKom_(o).filter(function (k) { return k.e !== id || k.nr > ny.klar; });
    }, true);
  } else d = delatLas_('samtalval');
  // egna: någon annans telefon, den ska inte ha Niklas kontaktlistor (niklasEnhet_ i Kontakter.js)
  return { v: Number(d.v) || 0, egna: niklasEnhet_(id) === false, kom: samvKom_(d).filter(function (k) { return k.e === id; }).map(function (k) { return { nr: k.nr, id: k.id, v: k.v }; }) };
}
