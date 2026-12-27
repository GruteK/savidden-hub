/**
 * Ekonomi: kontoutdrag som mejlas in (Niklas 2026-12-27: Jessi mejlar sina filer i stället för att importera själv).
 *
 * En gång per kväll (från kl. 20, ur jobImport) läses nya mejl från en bestämd avsändare i en bestämd Gmail-etikett.
 * Bifogade Swedbank-utdrag (Excel eller CSV) läses in via ekoImport_, som hoppar över rader som redan finns.
 *  - Gmail används bara för läsning (gmail.readonly). Mejl ändras eller raderas aldrig.
 *  - Bara konton som tillhör konfigurerad person kan få rader. Kontot väljs av filens egen rubrik, annars filnamnet.
 *  - Avsändaren måste stämma exakt och mejlet vara äkta (dmarc=pass), annars läses inget.
 *
 * Filer i data/eko/ (aldrig i repot):
 *   mejlkonfig.json  { fran: 'adress', etikett: '#HUB', agare: 'jessi' }   saknas den är funktionen av
 *   mejlimport.json  { senast, klara: [mejl-id] }
 * Resultatet per fil hamnar i importloggen (ekoLoggaImport_ i EkoImport.js), tillsammans med importer för hand.
 */
var EKO_MEJL_KLOCKAN_ = 20, EKO_MEJL_MAX_BYTE_ = 5e6;

function ekoMejlLage_() { return ekoLas_('mejlimport', { senast: '', klara: [] }); }

/* Ur jobImport varje timme: kör första gången direkt, sedan en gång per dag från kl. 20. Ett fel ger nytt försök nästa timme. */
function ekoMejlKvall_() {
  var idag = Utilities.formatDate(new Date(), 'Europe/Stockholm', 'yyyy-MM-dd'), dag = prop_('EKO_MEJL_DAG');
  if (dag === idag) return;
  if (dag && Number(Utilities.formatDate(new Date(), 'Europe/Stockholm', 'H')) < EKO_MEJL_KLOCKAN_) return;
  if (!ekoLas_('mejlkonfig')) return;
  ekoMejlKor_();
  // Första körningen på dagtid räknas inte som kvällens
  PropertiesService.getScriptProperties().setProperty('EKO_MEJL_DAG', dag ? idag : 'start');
}

/* Fliken Import: importloggen och när mejlen kollades. kor: true hämtar nya mejl direkt. */
function ekoImportlogg_(params) {
  var pa = !!ekoLas_('mejlkonfig');
  if (pa && params.kor) ekoMejlKor_();
  return { mejl: pa, mejlSenast: pa ? ekoMejlLage_().senast : '', klockan: EKO_MEJL_KLOCKAN_, logg: ekoLas_('importlogg', { rader: [] }).rader };
}

function ekoMejlKor_() {
  var k = ekoLas_('mejlkonfig'), lage = ekoMejlLage_(), nya = 0, fel = 0;
  var q = 'label:' + k.etikett + ' from:' + k.fran + ' has:attachment newer_than:60d';
  var ids = (paketGmail_('messages?maxResults=50&q=' + encodeURIComponent(q)).messages || []).map(function (m) { return m.id; })
    .filter(function (id) { return lage.klara.indexOf(id) < 0; }).reverse();   // äldsta först
  ids.forEach(function (id) {
    var rader = ekoMejlLas_(paketGmail_('messages/' + id + '?format=full'), k);   // tillfälliga fel kastas: mejlet tas nästa gång
    rader.forEach(function (r) { r.kalla = 'mejl'; r.vem = k.agare; nya += r.nya || 0; if (r.fel) fel++; });
    lage.klara.push(id);
    lage.klara = lage.klara.slice(-300);
    ekoSkriv_('mejlimport', lage);   // efter varje mejl, så att inget läses om vid avbrott
    ekoLoggaImport_(rader);
  });
  lage.senast = new Date().toISOString();
  ekoSkriv_('mejlimport', lage);
  logJob_('mejlimport', fel ? 'VARNING' : 'OK', ids.length + ' nya mejl, ' + nya + ' nya rader' + (fel ? ', ' + fel + ' filer gick inte att läsa' : ''));
}

function ekoMejlAkta_(headers, fran) {
  var h = function (n) { return (headers || []).filter(function (x) { return x.name.toLowerCase() === n; }).map(function (x) { return x.value; }); };
  var f = h('from'), adr = f.length === 1 ? (/<([^<>]+)>\s*$/.exec(f[0]) || [0, f[0]])[1].trim().toLowerCase() : '';
  // Bara Gmails egen kontroll räknas (den översta raden), inte rader som avsändaren själv kan ha lagt till
  return adr === String(fran).toLowerCase() && /^\s*mx\.google\.com;[\s\S]*\bdmarc=pass\b/i.test(h('authentication-results')[0] || '');
}

/* Läser alla bilagor i ett mejl. Ett svar per fil; fel i en fil stoppar inte de andra. */
function ekoMejlLas_(msg, k) {
  if (!ekoMejlAkta_(msg.payload && msg.payload.headers, k.fran)) return [{ fil: '(mejl)', fel: 'Avsändaren gick inte att bekräfta, så mejlet lästes inte.' }];
  var filer = [];
  (function gaa(p) { if (p.filename && p.body) filer.push(p); (p.parts || []).forEach(gaa); })(msg.payload);
  return filer.filter(function (p) { return !/^image\//.test(p.mimeType || ''); }).slice(0, 20).map(function (p) {
    var ut = { fil: String(p.filename).slice(0, 100) };
    if (!/\.(xlsx|csv|txt)$/i.test(p.filename)) { ut.fel = 'Filtypen går inte att läsa. Skicka Excel (.xlsx) eller CSV från banken.'; return ut; }
    if (p.body.size > EKO_MEJL_MAX_BYTE_) { ut.fel = 'Filen är för stor.'; return ut; }
    var data = p.body.data || paketGmail_('messages/' + msg.id + '/attachments/' + p.body.attachmentId).data;
    var t;
    try { t = ekoMejlTolka_(ekoMejlRader_(Utilities.base64DecodeWebSafe(data), p.filename), p.filename, k.agare); }
    catch (e) { ut.fel = e.status ? e.message : 'Filen gick inte att läsa.'; return ut; }
    var s = ekoImport_({ konto: t.konto.id, typ: 'swed', rader: t.rader, skriv: true });
    ut.konto = t.konto.namn; ut.agare = t.konto.agare; ut.nya = s.nya; ut.fanns = s.dubbletter; ut.fran = s.fran; ut.till = s.till;
    if (s.ogiltiga) ut.fel = s.ogiltiga + ' rader gick inte att läsa.';
    return ut;
  });
}

/* ---------- filen till rader ---------- */
function ekoMejlRader_(bytes, namn) {
  if (/\.xlsx$/i.test(namn)) {
    var del = {};
    Utilities.unzip(Utilities.newBlob(bytes, 'application/zip')).forEach(function (b) {
      if (/^xl\/(sharedStrings|worksheets\/sheet1)\.xml$/.test(b.getName())) del[b.getName()] = b.getDataAsString('UTF-8');
    });
    return ekoXlsxRader_(del['xl/worksheets/sheet1.xml'], del['xl/sharedStrings.xml'] || '');
  }
  var blob = Utilities.newBlob(bytes), t = blob.getDataAsString('UTF-8');
  if (t.indexOf('\uFFFD') >= 0) t = blob.getDataAsString('windows-1252');
  t = t.replace(/^\uFEFF/, '');
  var antal = function (c) { return t.slice(0, 2000).split(c).length; };
  var skilj = antal(';') > antal(',') ? ';' : antal('\t') > antal(',') ? '\t' : ',';
  return Utilities.parseCsv(t, skilj);
}
function ekoXmlText_(s) {
  return s.replace(/&#(x?)([0-9a-f]+);/gi, function (a, x, n) { return String.fromCodePoint(parseInt(n, x ? 16 : 10)); })
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}
/* Cellerna läses en och en. Filens egen <dimension> används inte: Swedbank skriver alltid A1:L9 där, hur många rader som än följer. */
function ekoXlsxRader_(blad, strangar) {
  if (!blad) throw httpError_(400, 'Excelfilen saknar blad.');
  var ihop = function (x) { var ut = '', m, re = /<t(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/t>)/g; while ((m = re.exec(x))) ut += ekoXmlText_(m[1] || ''); return ut; };
  var ord = [], rader = [], m, re = /<si(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/si>)/g;
  while ((m = re.exec(strangar))) ord.push(ihop(m[1] || ''));
  re = /<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  while ((m = re.exec(blad))) {
    var ref = /\br="([A-Z]+)(\d+)"/.exec(m[1]), typ = (/\bt="(\w+)"/.exec(m[1]) || [])[1], v = (/<v>([\s\S]*?)<\/v>/.exec(m[2] || '') || [])[1];
    if (!ref) continue;
    var kol = ref[1].split('').reduce(function (a, c) { return a * 26 + c.charCodeAt(0) - 64; }, 0) - 1, rad = Number(ref[2]) - 1;
    if (kol > 50 || rad > 20000) continue;
    var varde = typ === 'inlineStr' ? ihop(m[2] || '') : v === undefined ? '' : typ === 's' ? ord[Number(v)] : typ === 'str' ? ekoXmlText_(v) : Number(v);
    (rader[rad] = rader[rad] || [])[kol] = varde;
  }
  for (var i = 0; i < rader.length; i++) rader[i] = Array.from(rader[i] || [], function (x) { return x === undefined ? '' : x; });
  return rader;
}

/* Rätt konto och rader i kontots egna kolumner (EKO_LAYOUT_.swed). */
function ekoMejlTolka_(rader, filnamn, agare) {
  var low = [], rubrik = -1;
  for (var i = 0; i < Math.min(rader.length, 40) && rubrik < 0; i++) {
    low = rader[i].map(function (c) { return ekoTxt_(c).toLowerCase(); });
    if (low.indexOf('bokföringsdag') >= 0 && low.indexOf('belopp') >= 0 && low.indexOf('beskrivning') >= 0) rubrik = i;
  }
  if (rubrik < 0) throw httpError_(400, 'Filen liknar inget kontoutdrag från Swedbank.');
  var konton = ekoKonfigJson_().konton.filter(function (k) { return k.agare === agare && k.typ === 'swed'; });
  var topp = rader.slice(0, rubrik).map(function (r) { return ekoTxt_(r[0]).toLowerCase(); });
  var konto = konton.filter(function (k) { return topp.indexOf('transaktioner ' + k.namn.toLowerCase()) >= 0; });
  if (!konto.length && !topp.some(function (x) { return /^transaktioner /.test(x); })) {
    konto = konton.filter(function (k) { return filnamn.toLowerCase().indexOf(k.namn.toLowerCase()) >= 0; });
  }
  if (konto.length !== 1) throw httpError_(400, 'Det gick inte att avgöra vilket konto filen hör till.');
  var ix = ['radnummer', 'bokföringsdag', 'transaktionsdag', 'valutadag', 'referens', 'beskrivning', 'belopp', 'bokfört saldo'].map(function (n) { return low.indexOf(n); });
  var dat = function (v) { return typeof v === 'number' && v > 20000 && v < 80000 ? new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10) : ekoIso_(v); };
  var ut = rader.slice(rubrik + 1).filter(function (r) { return r.some(function (c) { return ekoTxt_(c) !== ''; }); }).map(function (r) {
    var c = function (n) { return ix[n] < 0 || r[ix[n]] === undefined ? '' : r[ix[n]]; }, d = dat(c(1));
    return ['', d, dat(c(2)) || d, dat(c(3)) || d, ekoTxt_(c(4)), ekoTxt_(c(5)), c(6), c(7)];
  });
  if (!ut.length) throw httpError_(400, 'Filen innehåller inga transaktioner.');
  return { konto: konto[0], rader: ut };
}
