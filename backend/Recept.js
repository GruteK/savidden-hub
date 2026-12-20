/**
 * Recept (Niklas 2026-12-18): GK Launchers receptwidget söker bland sparade recept och sparar nya från en länk.
 * Recepten ligger i arket "Recept" i hubbens Drive-mapp (id i Script Property RECEPT_ARK), en rad per recept.
 *
 * Launchern når det här med FEED_KEY via action "recept" (Main.js). Det enda som skrivs är rader i just det arket.
 * När ett recept sparas från en länk hämtar hubben sidan (bara https, högst 3 MB) och läser receptets
 * strukturerade data (schema.org Recipe i JSON-LD), som ICA, Köket, Arla, Coop m.fl. har. Inget annat från
 * sidan sparas, och sidans innehåll loggas aldrig.
 *
 * Kolumner: ID, NAMN, URL, BILD, MINUTER, PORTIONER, INGREDIENSER (JSON-lista), STEG (JSON-lista),
 * TAGGAR, KÄLLA, SPARAD, FAVORIT, KATEGORI.
 *
 * Sök på ingredienser (Niklas 2026-12-19): op "sok" söker på ICA, Arla, Köket, 56kilo, Tasteline och Zeta med det man har hemma, läser
 * träffarnas receptdata och returnerar dem sorterade efter hur många av ingredienserna som finns med.
 * Inget sparas förrän man trycker Spara (op "spara" med länken). Kategori gissas från receptets
 * recipeCategory (annars namnet) och kan ändras i kortet (op "kategori").
 */
var RECEPT_ARK_NAMN_ = 'Recept';
var RECEPT_KOLUMNER_ = ['ID', 'NAMN', 'URL', 'BILD', 'MINUTER', 'PORTIONER', 'INGREDIENSER', 'STEG', 'TAGGAR', 'KÄLLA', 'SPARAD', 'FAVORIT', 'KATEGORI'];
var RECEPT_KATEGORIER_ = ['Middag', 'Soppa', 'Sallad', 'Förrätt & smårätt', 'Frukost', 'Bakning', 'Efterrätt', 'Sås & tillbehör', 'Dryck', 'Övrigt'];
var RECEPT_UA_ = { 'User-Agent': 'Mozilla/5.0 (Savidden Hub receptläsare)' };
var RECEPT_MAX_ = 1000;

function receptArkId_() {
  var id = prop_('RECEPT_ARK');
  if (id) {
    try { if (!DriveApp.getFileById(id).isTrashed()) return id; } catch (e) { /* borttaget: leta igen */ }
  }
  id = '';
  var it = DriveApp.getFilesByName(RECEPT_ARK_NAMN_);
  while (it.hasNext()) {
    var f = it.next();
    if (f.getMimeType() === MimeType.GOOGLE_SHEETS && !f.isTrashed()) { id = f.getId(); break; }
  }
  if (!id) {
    id = SpreadsheetApp.create(RECEPT_ARK_NAMN_).getId();
    var mapp = prop_('DRIVE_FOLDER_ID');
    if (mapp) { try { DriveApp.getFileById(id).moveTo(DriveApp.getFolderById(mapp)); } catch (e) { /* ligger kvar i Min enhet */ } }
  }
  PropertiesService.getScriptProperties().setProperty('RECEPT_ARK', id);
  return id;
}

function receptBlad_() {
  var sh = SpreadsheetApp.openById(receptArkId_()).getSheets()[0];
  if (String(sh.getRange(1, 1).getValue()) !== 'ID') {
    sh.getRange(1, 1, 1, RECEPT_KOLUMNER_.length).setValues([RECEPT_KOLUMNER_]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange(1, 1, sh.getMaxRows(), RECEPT_KOLUMNER_.length).setNumberFormat('@');
  } else if (String(sh.getRange(1, 13).getValue()) !== 'KATEGORI') {
    if (sh.getMaxColumns() < 13) sh.insertColumnsAfter(sh.getMaxColumns(), 13 - sh.getMaxColumns());
    sh.getRange(1, 13).setValue('KATEGORI').setFontWeight('bold');
    sh.getRange(1, 13, sh.getMaxRows(), 1).setNumberFormat('@');
  }
  return sh;
}

/** Text till en cell: en rad, begränsad längd, och aldrig en formel. */
function receptText_(v, max) {
  var s = String(v == null ? '' : v).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, max);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function receptLista_(v, maxN, maxLen) {
  return (Array.isArray(v) ? v : []).map(function (x) { return receptText_(x, maxLen); }).filter(String).slice(0, maxN);
}

/** ISO 8601-tid (PT1H30M) till minuter. */
function receptMinuter_(iso) {
  var m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/.exec(String(iso || ''));
  if (!m) return '';
  var min = (Number(m[1] || 0) * 1440) + (Number(m[2] || 0) * 60) + Number(m[3] || 0);
  return min > 0 && min < 10000 ? String(min) : '';
}

function receptRad_(r) {
  return {
    id: String(r[0]), namn: String(r[1]), url: String(r[2]), bild: String(r[3]),
    minuter: Number(r[4]) || null, portioner: String(r[5]),
    ingredienser: receptParse_(r[6]), steg: receptParse_(r[7]),
    taggar: String(r[8]), kalla: String(r[9]), sparad: String(r[10]), favorit: String(r[11]) === '1',
    kategori: RECEPT_KATEGORIER_.indexOf(String(r[12] || '')) >= 0 ? String(r[12]) : receptKategori_(r[8], r[1]),
  };
}

/** Gissar kategori: först receptets egna kategorier/taggar, sedan namnet. */
function receptKategori_(kategorier, namn) {
  var regler = [
    ['Bakning', /bakning|bakverk|kakor|småkak|mjuka kakor|bröd|bullar|\bbulle|tårta|tårtor|muffins|cupcakes|cookies|scones|fika|kladdkaka|sockerkaka/],
    ['Efterrätt', /efterrätt|dessert|glass|sorbet|mousse|pannacotta|crumble|smulpaj/],
    ['Frukost', /frukost|brunch|gröt|overnight oats/],
    ['Dryck', /dryck|drink|smoothie|cocktail|glögg|saft|lemonad|mocktail/],
    ['Soppa', /soppa|soppor/],
    ['Sallad', /sallad/],
    ['Förrätt & smårätt', /förrätt|smårätt|tilltugg|plockmat|snacks|mellanmål|tapas|dipp|bites/],
    ['Sås & tillbehör', /^sås|\bsåser|tillbehör|dressing|marinad|pesto|röra/],
    ['Middag', /huvudrätt|middag|varmrätt|lunch|vardagsmat|gryta|pasta|wok|paj|lasagne|gratäng|biff|burgare|tacos|curry|risotto/],
  ];
  function test(s, utanSas) {
    s = String(s || '').toLowerCase();
    for (var i = 0; i < regler.length; i++) {
      if (utanSas && regler[i][0] === 'Sås & tillbehör') continue;
      if (regler[i][1].test(s)) return regler[i][0];
    }
    return '';
  }
  // Namnet "Kyckling med currysås" är ingen sås, så namnet får inte ge Sås & tillbehör.
  var n = String(namn || '').toLowerCase();
  return test(kategorier) || test(n, true) || (/sås$/.test(n) && n.indexOf(' med ') === -1 ? 'Sås & tillbehör' : '') || 'Övrigt';
}

function receptParse_(s) {
  try { var a = JSON.parse(String(s || '[]')); return Array.isArray(a) ? a.map(String) : []; } catch (e) { return []; }
}

/** Letar upp ett schema.org Recipe i sidans JSON-LD. */
function receptFranHtml_(html) {
  var re = /<script[^>]+type=["']application\/ld(?:\+|&#x2B;|&#43;)json["'][^>]*>([\s\S]*?)<\/script>/gi;
  var m;
  function hitta(o, djup) {
    if (!o || typeof o !== 'object' || djup > 6) return null;
    if (Array.isArray(o)) { for (var i = 0; i < o.length; i++) { var r = hitta(o[i], djup + 1); if (r) return r; } return null; }
    var typ = o['@type'];
    if (typ === 'Recipe' || (Array.isArray(typ) && typ.indexOf('Recipe') !== -1)) return o;
    return hitta(o['@graph'], djup + 1) || hitta(o.mainEntity, djup + 1);
  }
  while ((m = re.exec(html)) !== null) {
    try { var r = hitta(JSON.parse(m[1].trim()), 0); if (r) return r; } catch (e) { /* trasig JSON-LD: nästa */ }
  }
  return null;
}

function receptSteg_(ins) {
  var ut = [];
  (function ga(x) {
    if (!x) return;
    if (typeof x === 'string') { x.split(/\r?\n+/).forEach(function (s) { if (s.trim()) ut.push(s); }); return; }
    if (Array.isArray(x)) { x.forEach(ga); return; }
    if (x.itemListElement) { if (x.name) ut.push(String(x.name).toUpperCase()); ga(x.itemListElement); return; }
    if (x.text) ut.push(x.text);
    else if (x.name) ut.push(x.name);
  })(ins);
  return ut;
}

function receptBild_(img) {
  if (!img) return '';
  if (Array.isArray(img)) img = img[img.length > 1 ? 1 : 0];
  if (typeof img === 'object') img = img.url || img.contentUrl || '';
  img = String(img || '');
  return /^https:\/\//.test(img) ? img.slice(0, 500) : '';
}

/** Plockar ut https-länken ur en delad text. */
function receptUrl_(url) {
  var mUrl = /https:\/\/[^\s<>"']+/.exec(String(url || '').trim()); // en delad text kan innehålla mer än länken
  if (!mUrl) throw httpError_(400, 'Ange en https-länk till ett recept');
  return mUrl[0].slice(0, 500);
}

/**
 * Vissa sajter (56kilo) klistrar ihop flera ingrediensrader: "3 dl grädde2 dl creme fraiche1 pkt saffran".
 * Delar bara rader där det händer minst två gånger, så vanliga rader lämnas orörda.
 */
function receptDela_(lista) {
  if (!Array.isArray(lista)) return lista;
  var ut = [];
  lista.forEach(function (x) {
    var t = String(x == null ? '' : x);
    var skarvar = t.match(/[a-zåäöé)][0-9½¼¾]|[a-zåäö][A-ZÅÄÖ]/g) || [];
    if (skarvar.length < 2) { ut.push(x); return; }
    t.replace(/([a-zåäöé)])(?=[0-9½¼¾])|([a-zåäö])(?=[A-ZÅÄÖ])/g, '$1$2\n').split('\n').forEach(function (d) { if (d.trim()) ut.push(d.trim()); });
  });
  return ut;
}

/** Gör om sidans receptdata till ett receptobjekt, eller null om sidan saknar receptdata. */
function receptTolka_(url, html) {
  var r = receptFranHtml_(html);
  if (!r) return null;
  var yld = Array.isArray(r.recipeYield) ? r.recipeYield[0] : r.recipeYield;
  var kat = [].concat(r.recipeCategory || []);
  var taggar = [].concat(kat, r.recipeCuisine || [], typeof r.keywords === 'string' ? r.keywords.split(',') : (r.keywords || []));
  // Tomt namn i receptdatan (56kilo har det ibland): ta sidans og:title i stället.
  var og = /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i.exec(html);
  var namn = receptText_(r.name, 200) || (og ? receptText_(og[1].replace(/&amp;/g, '&').replace(/&#8211;|&ndash;/g, '–').replace(/\s+[-–|]\s+56kilo.*$/i, ''), 200) : '') || 'Recept';
  return {
    namn: namn,
    url: url,
    bild: receptBild_(r.image),
    minuter: receptMinuter_(r.totalTime || r.cookTime || r.prepTime),
    portioner: receptText_(yld, 40),
    ingredienser: receptLista_(receptDela_(r.recipeIngredient || r.ingredients), 80, 200),
    steg: receptLista_(receptSteg_(r.recipeInstructions), 60, 1000),
    taggar: receptLista_(taggar, 12, 40).join(', '),
    kalla: url.replace(/^https:\/\/(www\.)?/, '').split('/')[0],
    kategori: receptKategori_(kat.join(', ') || taggar.join(', '), namn),
  };
}

/** Hämtar en receptsida och gör om den till en rad. */
function receptHamta_(url) {
  url = receptUrl_(url);
  var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true, headers: RECEPT_UA_ });
  if (res.getResponseCode() !== 200) throw httpError_(502, 'Sidan svarade ' + res.getResponseCode());
  if (res.getBlob().getBytes().length > 3 * 1024 * 1024) throw httpError_(413, 'Sidan är för stor');
  var r = receptTolka_(url, res.getContentText());
  if (!r) throw httpError_(422, 'Hittade inget recept på sidan (den saknar receptdata)');
  return r;
}

/** Ett sökord ("tomater") finns i en ingrediensrad ("400 g krossade tomater") – tål enkel böjning. */
function receptHar_(rad, ord) {
  rad = String(rad).toLowerCase();
  if (rad.indexOf(ord) !== -1) return true;
  var stam = ord.replace(/(arna|erna|orna|ar|er|or|na|en|n|r)$/, '');
  return stam.length >= 4 && rad.indexOf(stam) !== -1;
}

/** Ingredienslistan från launchern: lista eller text med komma/radbrytning. */
function receptOrd_(v) {
  var a = Array.isArray(v) ? v : String(v || '').split(/[,;\n]+/);
  var ut = [];
  a.forEach(function (x) {
    var s = String(x).toLowerCase().replace(/[^a-zåäöéèüæø0-9 \-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (s && ut.indexOf(s) === -1) ut.push(s);
  });
  return ut.slice(0, 10);
}

var RECEPT_SOK_KALLOR_ = {
  ica: { namn: 'ICA', bas: 'https://www.ica.se', url: function (q) { return 'https://www.ica.se/recept/?q=' + encodeURIComponent(q).replace(/%20/g, '+'); },
    re: /href="((?:https:\/\/www\.ica\.se)?\/recept\/[a-z0-9-]+-\d+\/)"/g },
  arla: { namn: 'Arla', bas: 'https://www.arla.se', url: function (q) { return 'https://www.arla.se/recept/?search=' + encodeURIComponent(q); },
    re: /href="((?:https:\/\/www\.arla\.se)?\/recept\/[a-z0-9-]+\/)"/g, utom: /\/recept\/arla-mat-app\/$/ },
  // Källorna nedan har sök-API:er som svarar med JSON (testat 2026-12-20). lchf = lägg till "lchf" i sökordet.
  koket: { namn: 'Köket', url: function (q, lchf) { return 'https://www.koket.se/api/search?query=' + encodeURIComponent(lchf ? q + ' lchf' : q); },
    json: function (d) { return (d.items || []).filter(function (x) { return x.type === 'recipe' && /^\//.test(x.url || ''); })
      .map(function (x) { return 'https://www.koket.se' + x.url; }); } },
  s56kilo: { namn: '56kilo', url: function (q) { return 'https://www.56kilo.se/wp-json/wp/v2/search?per_page=12&search=' + encodeURIComponent(q); },
    json: function (d) { return (Array.isArray(d) ? d : []).filter(function (x) { return x.subtype === 'post'; }).map(function (x) { return x.url; }); } },
  tasteline: { namn: 'Tasteline', url: function (q) { return 'https://www.tasteline.com/wp-json/wp/v2/search?per_page=12&search=' + encodeURIComponent(q); },
    json: function (d) { return (Array.isArray(d) ? d : []).map(function (x) { return x.url; }).filter(function (u) { return /^https:\/\/www\.tasteline\.com\/recept\//.test(u || ''); }); } },
  zeta: { namn: 'Zeta', url: function (q) { return 'https://www.zeta.nu/wp-json/wp/v2/oa_recipe?_fields=link&per_page=12&search=' + encodeURIComponent(q); },
    json: function (d) { return (Array.isArray(d) ? d : []).map(function (x) { return x.link; }); } },
};
var RECEPT_STD_KALLOR_ = ['ica', 'arla', 'koket', 's56kilo', 'tasteline', 'zeta'];

/**
 * LCHF (Niklas 2026-12-20): recept med pasta, ris, potatis, bröd, socker, mjöl m.m. sorteras bort när LCHF är ikryssat.
 * Kollar varje ord, så sammansättningar som "carnaroliris" och "vetemjöl" fångas. Undantag: blomkålsris,
 * mandelmjöl, currypasta och liknande.
 */
var RECEPT_KH_HELT_ = /^(ris|risoni|risotto|nudl\w*|gnocchi|couscous|bulgur|matvete|tortilla\w*|baguette\w*|panko|havregryn|potatis\w*|majsstärkelse|spaghetti|tagliatelle|penne|fusilli|makaron\w*|lasagne\w*|pasta\w*|bröd\w*|sirap|honung)$/;
var RECEPT_KH_SLUT_ = /(ris|pasta|bröd|mjöl|socker|potatis|nudlar|spaghetti|makaroner|tortillas?)$/;
var RECEPT_KH_UTOM_ = /^((blomkåls|broccoli)ris|(mandel|kokos|fiber|lupin|psyllium|sesam|chia)mjöl|(curry|chili|miso|tomat|anjovis|tryffel|wasabi|harissa|vitlöks|ingefärs|räk|krydd|oliv|sesam|jordnöts|mandel|sardell)pasta|pris|kris|paris|sockerfri)$/;
function receptKolhydrater_(rad) {
  var ord = String(rad).toLowerCase().split(/[^a-zåäöéüè]+/);
  for (var i = 0; i < ord.length; i++) {
    var w = ord[i];
    if (w.length < 3 || RECEPT_KH_UTOM_.test(w)) continue;
    if (RECEPT_KH_HELT_.test(w) || RECEPT_KH_SLUT_.test(w)) return w;
  }
  return '';
}

/** Söker på receptsajterna, returnerar sökträffarnas länkar per källa (i sidornas ordning). */
function receptSokLankar_(kallor, q, max, fel, lchf) {
  var svar = UrlFetchApp.fetchAll(kallor.map(function (k) {
    return { url: RECEPT_SOK_KALLOR_[k].url(q, lchf), muteHttpExceptions: true, followRedirects: true, headers: RECEPT_UA_ };
  }));
  var ut = {};
  svar.forEach(function (res, i) {
    var k = kallor[i], kd = RECEPT_SOK_KALLOR_[k];
    ut[k] = [];
    if (res.getResponseCode() !== 200) { fel.push(kd.namn + ' svarade ' + res.getResponseCode()); return; }
    if (kd.json) {
      var lista = [];
      try { lista = kd.json(JSON.parse(res.getContentText())); } catch (e) { fel.push(kd.namn + ' gav ett oväntat svar'); }
      lista.forEach(function (u) { if (/^https:\/\//.test(u || '') && ut[k].length < max && ut[k].indexOf(u) === -1) ut[k].push(u); });
      return;
    }
    var html = res.getContentText(), m;
    kd.re.lastIndex = 0;
    while ((m = kd.re.exec(html)) !== null && ut[k].length < max) {
      var u = m[1].charAt(0) === '/' ? kd.bas + m[1] : m[1];
      if (kd.utom && kd.utom.test(u)) continue;
      if (ut[k].indexOf(u) === -1) ut[k].push(u);
    }
  });
  return ut;
}

/**
 * Söker recept som innehåller det man har hemma. Söker med de tre första ingredienserna och, om en källa
 * ger för få träffar, med bara den första. Läser sedan högst 12 träffar och räknar hur många av
 * ingredienserna varje recept använder.
 */
/**
 * Huvudråvaror (kött, fågel, fisk). Ett recept som kräver en huvudråvara man inte har hemma sorteras sist
 * och märks (Niklas 2026-12-19: fick kyckling- och räkrecept fast han bara valt falukorv). Rader med buljong,
 * fond, sås m.m. räknas inte ("kycklingbuljong", "fisksås").
 */
var RECEPT_RAVAROR_ = ['kyckling', 'kalkon', 'anka', 'fläsk', 'bacon', 'pancetta', 'skinka', 'korv', 'chorizo', 'salami', 'köttfärs', 'nötfärs',
  'blandfärs', 'lammfärs', 'nötkött', 'högrev', 'entrecote', 'oxfilé', 'ryggbiff', 'biff', 'lamm', 'kalv', 'älg', 'rådjur', 'hjort', 'vilt',
  'lax', 'torsk', 'sej', 'kolja', 'gös', 'abborre', 'sill', 'makrill', 'tonfisk', 'fisk', 'räk', 'scampi', 'mussl', 'kräft', 'krabb', 'hummer', 'bläckfisk'];

function receptRavaror_(rader) {
  var ut = [];
  rader.forEach(function (rad) {
    rad = String(rad).toLowerCase();
    if (/buljong|fond|tärning|sås|kryddmix/.test(rad)) return;
    RECEPT_RAVAROR_.forEach(function (p) { if (rad.indexOf(p) !== -1 && ut.indexOf(p) === -1) ut.push(p); });
  });
  return ut;
}

/** Är huvudråvaran p täckt av det man har (falukorv täcker korv, kycklingfilé täcker kyckling)? */
function receptTackt_(p, ord) {
  return ord.some(function (w) { return w.indexOf(p) !== -1 || (p.length > 4 && p.indexOf(w) !== -1); });
}

/**
 * Söker recept som innehåller det man har hemma. Valda huvudråvaror (kött/fisk) styr sökningen först,
 * oavsett i vilken ordning de klickats. Ger en källa för få träffar söks det på bara huvudråvaran.
 * Läser sedan högst 12 träffar och sorterar: inga saknade huvudråvaror först, sedan flest av ingredienserna.
 */
function receptSok_(params, sparade) {
  var ord = receptOrd_(params.ingredienser);
  if (!ord.length) throw httpError_(400, 'Skriv minst en ingrediens');
  var kallor = (Array.isArray(params.kallor) ? params.kallor : RECEPT_STD_KALLOR_).filter(function (k) { return RECEPT_SOK_KALLOR_[k]; });
  if (!kallor.length) kallor = RECEPT_STD_KALLOR_;
  var lchf = params.lchf === true || params.lchf === 1 || params.lchf === '1' || params.lchf === 'true';
  var arRavara = function (w) { return RECEPT_RAVAROR_.some(function (p) { return w.indexOf(p) !== -1; }); };
  var huvud = ord.filter(arRavara);
  var ordning = huvud.concat(ord.filter(function (w) { return !arRavara(w); }));
  var fel = [];
  var lankar = receptSokLankar_(kallor, ordning.slice(0, huvud.length ? 2 : 3).join(' '), 8, fel, lchf);
  var fa = kallor.filter(function (k) { return lankar[k].length < 4; });
  if (fa.length && ordning.length > 1) {
    var extra = receptSokLankar_(fa, ordning[0], 8, [], lchf);
    fa.forEach(function (k) { extra[k].forEach(function (u) { if (lankar[k].indexOf(u) === -1) lankar[k].push(u); }); });
  }
  // Varva källorna så att alla syns, högst 18 sidor (24 med LCHF, eftersom en del sorteras bort).
  var maxSidor = lchf ? 24 : 18, urls = [];
  for (var i = 0; urls.length < maxSidor && i < 16; i++) kallor.forEach(function (k) { if (lankar[k][i] && urls.length < maxSidor) urls.push(lankar[k][i]); });
  var sidor = urls.length ? UrlFetchApp.fetchAll(urls.map(function (u) { return { url: u, muteHttpExceptions: true, followRedirects: true, headers: RECEPT_UA_ }; })) : [];
  var traffar = [];
  sidor.forEach(function (res, i) {
    if (res.getResponseCode() !== 200 || res.getBlob().getBytes().length > 3 * 1024 * 1024) return;
    var r = receptTolka_(urls[i], res.getContentText());
    if (!r) return;
    r.matchar = ord.filter(function (w) { return r.ingredienser.some(function (rad) { return receptHar_(rad, w); }); });
    if (!r.matchar.length) return;
    if (lchf && r.ingredienser.some(receptKolhydrater_)) return;
    r.antal = ord.length;
    r.saknas = receptRavaror_(r.ingredienser).filter(function (p) { return !receptTackt_(p, ord); })
      .filter(function (p, j, a) { return !a.some(function (q) { return q !== p && q.indexOf(p) !== -1; }); }); // "korv" bort om "falukorv"
    r.saknas = r.saknas.map(function (p) { return { 'räk': 'räkor', 'mussl': 'musslor', 'kräft': 'kräftor', 'krabb': 'krabba' }[p] || p; });
    r.huvud = huvud.filter(function (w) { return r.matchar.indexOf(w) !== -1; }).length;
    r.sparad = sparade.indexOf(r.url) !== -1;
    traffar.push(r);
  });
  traffar.sort(function (a, b) {
    return ((a.saknas.length > 0) - (b.saknas.length > 0)) || (b.huvud - a.huvud) ||
      (b.matchar.length - a.matchar.length) || (a.ingredienser.length - b.ingredienser.length);
  });
  traffar.forEach(function (r) { delete r.huvud; });
  return { traffar: traffar, ingredienser: ord, fel: fel, lchf: lchf };
}

/**
 * params.op:
 *  - "lista": alla sparade recept (nyast först).
 *  - "spara": { url } eller { namn, ingredienser, steg } för ett eget recept. Samma länk två gånger = uppdateras.
 *  - "sok": { ingredienser: [..] eller "a, b, c", kallor?: ["ica","arla","koket","s56kilo","tasteline","zeta"], lchf?: true } -> { traffar: [recept + matchar, antal, saknas (huvudråvaror man inte har), sparad], ingredienser, fel }.
 *  - "kategori": { id, kategori } (en av RECEPT_KATEGORIER_)
 *  - "favorit": { id, on }
 *  - "ta_bort": { id }
 */
function feedRecept_(params) {
  params = params && typeof params === 'object' ? params : {};
  var op = String(params.op || 'lista');
  if (['lista', 'sok', 'spara', 'favorit', 'kategori', 'ta_bort'].indexOf(op) === -1) throw httpError_(400, 'Okänd receptåtgärd');
  var sh = receptBlad_();
  function alla() {
    var last = sh.getLastRow();
    return last > 1 ? sh.getRange(2, 1, last - 1, RECEPT_KOLUMNER_.length).getDisplayValues() : [];
  }
  if (op === 'lista') return { recept: alla().map(receptRad_).reverse(), kategorier: RECEPT_KATEGORIER_ };
  if (op === 'sok') return receptSok_(params, alla().map(function (x) { return String(x[2]); }));

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var rader = alla();
    var ids = rader.map(function (r) { return String(r[0]); });
    if (op === 'spara') {
      var r = params.url ? receptHamta_(params.url) : {
        namn: receptText_(params.namn, 200), url: '', bild: '', minuter: String(Number(params.minuter) || ''),
        portioner: receptText_(params.portioner, 40),
        ingredienser: receptLista_(params.ingredienser, 80, 200), steg: receptLista_(params.steg, 60, 1000),
        taggar: receptText_(params.taggar, 200), kalla: 'eget', kategori: '',
      };
      if (!r.kategori) r.kategori = receptKategori_(r.taggar, r.namn);
      if (RECEPT_KATEGORIER_.indexOf(String(params.kategori || '')) >= 0) r.kategori = String(params.kategori);
      if (!r.namn) throw httpError_(400, 'Receptet behöver ett namn');
      var i = r.url ? rader.map(function (x) { return x[2]; }).indexOf(r.url) : -1;
      if (i === -1 && rader.length >= RECEPT_MAX_) throw httpError_(413, 'Max ' + RECEPT_MAX_ + ' recept');
      var id = i >= 0 ? ids[i] : String(Date.now());
      // En kategori man själv valt i kortet behålls när samma länk sparas igen.
      var kategori = i >= 0 && RECEPT_KATEGORIER_.indexOf(String(rader[i][12] || '')) >= 0 && !params.kategori ? String(rader[i][12]) : r.kategori;
      var rad = [id, r.namn, r.url, r.bild, r.minuter, r.portioner, JSON.stringify(r.ingredienser), JSON.stringify(r.steg),
        r.taggar, r.kalla, Utilities.formatDate(new Date(), 'Europe/Stockholm', 'yyyy-MM-dd HH:mm'), i >= 0 ? rader[i][11] : '', kategori];
      sh.getRange(i >= 0 ? i + 2 : sh.getLastRow() + 1, 1, 1, rad.length).setNumberFormat('@').setValues([rad]);
      return { recept: receptRad_(rad), nytt: i < 0 };
    }
    var j = ids.indexOf(String(params.id || ''));
    if (j < 0) throw httpError_(404, 'Receptet finns inte');
    if (op === 'kategori') {
      var k = String(params.kategori || '');
      if (RECEPT_KATEGORIER_.indexOf(k) === -1) throw httpError_(400, 'Okänd kategori');
      sh.getRange(j + 2, 13).setNumberFormat('@').setValue(k);
      return { id: ids[j], kategori: k };
    }
    if (op === 'favorit') { sh.getRange(j + 2, 12).setNumberFormat('@').setValue(params.on ? '1' : ''); return { id: ids[j], favorit: !!params.on }; }
    sh.deleteRow(j + 2);
    return { id: ids[j], borttaget: true };
  } finally {
    lock.releaseLock();
  }
}
