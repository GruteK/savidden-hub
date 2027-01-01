/**
 * Nyhetskortet (Niklas 2026-12-20): rubriker från SVT Nyheter och Norrtelje Tidning via deras öppna RSS-flöden.
 * Bara läsning. Hämtas högst var 15:e minut (cache) och delas av webben (action "nyheter") och launchern
 * (feed include "nyheter"). Bara rubrik, ingress, länk, bild och tid går vidare; artiklarna öppnas hos tidningen.
 * FEED_NYHETER=0 stänger av i launchern.
 */

var NYHETER_KALLOR_ = [
  { id: 'svt', namn: 'SVT Nyheter', url: 'https://www.svt.se/nyheter/rss.xml' },
  { id: 'nt', namn: 'Norrtelje Tidning', url: 'https://www.norrteljetidning.se/rss' }
];
var NYHETER_MAX_PER_KALLA_ = 20;

/** Alla källor ihop, nyast först. En källa som inte svarar visas med fel; senast lyckade listan används då i 6 h. */
function nyheter_() {
  return cached_('nyheter1', 900, function () {
    var cache = CacheService.getScriptCache();
    var lista = [], kallor = [];
    NYHETER_KALLOR_.forEach(function (k) {
      var poster = null, fel = null;
      try {
        poster = nyheterHamta_(k);
        try { cache.put('nyheter:ok:' + k.id, JSON.stringify(poster), 21600); } catch (e) { /* för stor */ }
      } catch (e) {
        fel = String(e && e.message || e).slice(0, 120);
        try { poster = JSON.parse(cache.get('nyheter:ok:' + k.id) || 'null'); } catch (e2) { poster = null; }
      }
      kallor.push({ id: k.id, namn: k.namn, antal: poster ? poster.length : 0, fel: fel });
      if (poster) lista = lista.concat(poster);
    });
    lista.sort(function (a, b) { return (b.t || 0) - (a.t || 0); });
    return { t: Date.now(), kallor: kallor, lista: lista.slice(0, 40) };
  });
}

function nyheterHamta_(k) {
  var res = UrlFetchApp.fetch(k.url, {
    muteHttpExceptions: true, followRedirects: true,
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SaviddenHub RSS)', Accept: 'application/rss+xml, application/xml, text/xml' }
  });
  var kod = res.getResponseCode();
  if (kod !== 200) throw new Error(k.namn + ' svarade ' + kod);
  var xml = res.getContentText('UTF-8');
  var items = xml.match(/<item[\s>][\s\S]*?<\/item>/g) || [];
  var out = [];
  items.slice(0, NYHETER_MAX_PER_KALLA_).forEach(function (it) {
    var titel = nyheterText_(nyheterTagg_(it, 'title'));
    var lank = nyheterText_(nyheterTagg_(it, 'link'));
    if (!titel || !/^https:\/\//.test(lank)) return;
    var t = Date.parse(nyheterText_(nyheterTagg_(it, 'pubDate')) || nyheterText_(nyheterTagg_(it, 'dc:date')));
    var text = nyheterText_(nyheterTagg_(it, 'description'));
    out.push({
      id: k.id + ':' + sha256Hex_(lank).slice(0, 10),
      k: k.id,
      titel: titel.slice(0, 200),
      text: text.length > 240 ? text.slice(0, 237).replace(/\s+\S*$/, '') + ' …' : text,
      lank: lank,
      bild: nyheterBild_(it),
      t: isNaN(t) ? null : t
    });
  });
  if (!out.length) throw new Error(k.namn + ' gav inga artiklar');
  return out;
}

function nyheterTagg_(xml, namn) {
  var m = new RegExp('<' + namn.replace(':', '\\:') + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + namn.replace(':', '\\:') + '>', 'i').exec(xml);
  return m ? m[1] : '';
}

/** CDATA, HTML-taggar och entiteter bort, blanksteg ihop. */
function nyheterText_(s) {
  s = String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  // Två varv: beskrivningar är ofta HTML som i sin tur är entitetskodad (&lt;p&gt;).
  for (var i = 0; i < 2; i++) {
    s = s.replace(/<[^>]*>/g, ' ')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/g, "'")
      .replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(Number(n)); })
      .replace(/&#x([0-9a-f]+);/gi, function (m, n) { return String.fromCharCode(parseInt(n, 16)); })
      .replace(/&amp;/g, '&');
  }
  return s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Första bilden: media:content, media:thumbnail, enclosure (bild) eller en <img> i beskrivningen. Bara https. */
function nyheterBild_(it) {
  var kandidater = [];
  var re = /<(media:content|media:thumbnail|enclosure)\b([^>]*)>/gi, m;
  while ((m = re.exec(it))) {
    var url = (/\burl="([^"]+)"/i.exec(m[2]) || [])[1];
    var typ = (/\btype="([^"]+)"/i.exec(m[2]) || [])[1] || '';
    var medium = (/\bmedium="([^"]+)"/i.exec(m[2]) || [])[1] || '';
    if (url && (!typ || /^image\//i.test(typ)) && (!medium || medium === 'image')) kandidater.push(url);
  }
  var img = /<img[^>]+src=["']([^"']+)["']/i.exec(it.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"'));
  if (img) kandidater.push(img[1]);
  var bild = kandidater.map(function (u) { return u.replace(/&amp;/g, '&'); }).filter(function (u) { return /^https:\/\//.test(u); })[0];
  return bild || null;
}

/**
 * Lästa nyheter följer personen (Niklas 2027-01-01: "synka det över kontot så att det även försvinner på plattan"). Niklas och Jessi har varsin
 * lista, data/delat/lastNiklas.json och lastJessi.json: { v, ids: [artiklarnas id, senast läst sist] }. Bara de senaste 200 sparas, flödet
 * har högst 40 åt gången.
 */
var NYHET_LAST_ = Object.freeze({ niklas: 'lastNiklas', jessi: 'lastJessi' }), NYHET_LAST_MAX_ = 200;

function nyhetIds_(l) {
  return (Array.isArray(l) ? l : []).filter(function (id) { return typeof id === 'string' && /^[a-z]{1,8}:[0-9a-f]{10}$/.test(id); }).slice(-NYHET_LAST_MAX_);
}

/**
 * Action "nyhetLast" från launchern. params: { enhet, vem: 'niklas' | 'jessi', last: [id], olast: [id] }, olast = Ångra och Visa lästa igen.
 * Utan id:n läses listan bara. Tål att skickas igen. Svarar med ämnets nummer och hela listan.
 */
function feedNyhetLast_(params, enhet) {
  params = params && typeof params === 'object' ? params : {};
  var vem = String(params.vem || ''), last = nyhetIds_(params.last), olast = nyhetIds_(params.olast), o;
  if (LAPP_VEM_.indexOf(vem) < 0) throw httpError_(400, 'Okänd person');
  if (!last.length && !olast.length) o = delatLas_(NYHET_LAST_[vem]);
  else o = delatAndra_(NYHET_LAST_[vem], delatEnhetId_(params, enhet), function (o) {
    var fore = o.ids || [], ny = fore.filter(function (id) { return olast.indexOf(id) < 0; });
    last.forEach(function (id) { if (ny.indexOf(id) < 0) ny.push(id); });
    ny = ny.slice(-NYHET_LAST_MAX_);
    if (ny.join() === fore.join()) return false;
    o.ids = ny;
  }, true);
  return { v: Number(o.v) || 0, ids: o.ids || [] };
}

/** Launcherns flöde (include "nyheter"). */
function feedNyheter_() {
  if ((prop_('FEED_NYHETER') || '1') !== '1') return null;
  return nyheter_();
}
