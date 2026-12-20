/**
 * Paketspårning (Niklas 2026-12-20): läser fraktbolagens aviseringsmejl i ägarens Gmail och plockar ut
 * paket, status, leveransdag och hämtkod. Bara läsning (gmail.readonly via Gmails REST-API).
 * Mejlens innehåll sparas aldrig; bara de utplockade fälten går till launchern (feed include "paket").
 * Spårningsnummer kan också läggas till för hand (action "paket", op "lagg") och sparas i Script Property PAKET_MANUELLA.
 * FEED_PAKET=0 stänger av allt.
 */

var PAKET_BOLAG_ = [
  { namn: 'PostNord', dom: /postnord/i, lank: 'https://tracking.postnord.com/se/?id=' },
  { namn: 'DHL', dom: /dhl/i, lank: 'https://www.dhl.com/se-sv/home/tracking.html?tracking-id=' },
  { namn: 'Budbee', dom: /budbee/i, lank: 'https://tracking.budbee.com/' },
  { namn: 'Instabox', dom: /instabox/i, lank: 'https://track.instabox.io/' },
  { namn: 'Bring', dom: /bring/i, lank: 'https://tracking.bring.se/tracking/' },
  { namn: 'DB Schenker', dom: /schenker/i, lank: 'https://www.dbschenker.com/app/tracking-public/?refNumber=' },
  { namn: 'Airmee', dom: /airmee/i, lank: 'https://tracking.airmee.com/' },
  { namn: 'Early Bird', dom: /earlybird|early bird/i, lank: '' },
  { namn: 'UPS', dom: /ups\.com/i, lank: 'https://www.ups.com/track?loc=sv_SE&tracknum=' },
  { namn: 'GLS', dom: /gls/i, lank: 'https://gls-group.com/SE/sv/spara-paket?match=' },
  { namn: 'FedEx', dom: /fedex/i, lank: 'https://www.fedex.com/fedextrack/?trknbr=' }
];

var PAKET_AVS_ = '{from:postnord from:dhl from:budbee from:instabox from:bring from:schenker from:airmee from:earlybird from:ups from:gls from:fedex}';

/**
 * Hur långt bak mejlen läses (Niklas 2026-12-20: inte gamla paket som redan är klara). Script Property PAKET_FRAN:
 * "t:<ms>" = från en fast tidpunkt (Från idag i plattans inställningar), "d:<n>" = senaste n dagarna. Förval 21 dagar.
 */
function paketFran_() {
  var v = prop_('PAKET_FRAN') || 'd:21';
  var m = /^t:(\d+)$/.exec(v);
  if (m) return { ms: Number(m[1]), q: 'after:' + Math.floor(Number(m[1]) / 1000), v: v };
  var d = Math.max(1, Math.min(60, Number((/^d:(\d+)$/.exec(v) || [])[1]) || 21));
  return { ms: Date.now() - d * 86400000, q: 'newer_than:' + d + 'd', v: 'd:' + d };
}

/** Statusord, starkast först. Ordningen avgör vilken status ett mejl får. */
var PAKET_STATUS_ = [
  ['levererad', /(har levererats|är levererat|levererades|paketet är levererat|delivered)/i],
  ['hamta', /(kan hämtas|redo att hämtas|finns att hämta|hämta ditt paket|har kommit till|ombud|utlämningsställe|paketbox|ready for (pick ?up|collection))/i],
  ['idag', /(ute för leverans|levereras idag|kommer idag|levereras i dag|out for delivery|på väg till dig idag)/i],
  ['pavag', /(på väg|har skickats|skickat|är skickat|on its way|shipped|in transit|i transit|har tagits emot|förväntas)/i]
];

var PAKET_ORDNING_ = { idag: 0, hamta: 1, pavag: 2, info: 3, levererad: 4 };

function paketPa_() { return (prop_('FEED_PAKET') || '1') === '1'; }

function paketGmail_(path) {
  var res = UrlFetchApp.fetch('https://gmail.googleapis.com/gmail/v1/users/me/' + path, {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw httpError_(502, 'Gmail svarar ' + res.getResponseCode());
  return JSON.parse(res.getContentText('UTF-8'));
}

function paketB64_(s) {
  try { return Utilities.newBlob(Utilities.base64DecodeWebSafe(s)).getDataAsString('UTF-8'); } catch (e) { return ''; }
}

/** Textdelen av ett mejl (text/plain om den finns, annars HTML utan taggar). */
function paketText_(payload) {
  var plain = '', html = '';
  (function gaa(p) {
    if (!p) return;
    if (p.mimeType === 'text/plain' && p.body && p.body.data && !plain) plain = paketB64_(p.body.data);
    else if (p.mimeType === 'text/html' && p.body && p.body.data && !html) html = paketB64_(p.body.data);
    (p.parts || []).forEach(gaa);
  })(payload);
  var t = plain || html.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
  return t.replace(/\s+/g, ' ').slice(0, 20000);
}

function paketNummer_(text) {
  var m = text.match(/(?:spårningsnummer|kollinummer|kolli-id|sändningsnummer|sändnings-id|försändelse-id|paketnummer|tracking (?:number|id)|kollinr)\s*[:#]?\s*([A-Z0-9]{8,30})/i)
    || text.match(/\b([A-Z]{2}\d{9}SE)\b/)
    || text.match(/\b(00\d{16,18})\b/)
    || text.match(/\b(JVGL\d{8,})\b/i)
    || text.match(/\b(1Z[0-9A-Z]{16})\b/);
  return m ? m[1].toUpperCase() : '';
}

function paketTolka_(msg) {
  var h = {};
  (msg.payload && msg.payload.headers || []).forEach(function (x) { h[x.name.toLowerCase()] = x.value; });
  var fran = h.from || '';
  var bolag = PAKET_BOLAG_.filter(function (b) { return b.dom.test(fran); })[0];
  if (!bolag) return null;
  var amne = h.subject || '';
  var text = amne + ' ' + paketText_(msg.payload);
  var status = 'info';
  for (var i = 0; i < PAKET_STATUS_.length; i++) if (PAKET_STATUS_[i][1].test(text)) { status = PAKET_STATUS_[i][0]; break; }
  var handlare = (amne.match(/(?:från|from)\s+([A-Za-zÅÄÖåäö0-9&.' -]{2,40}?)(?:\s+(?:är|har|kommer|is|has)\b|[,.!:]|$)/i) || [])[1] || '';
  var datum = (text.match(/(?:beräknad leverans|leveransdag|levereras|beräknas levereras|leverans)\s*(?:den|:)?\s*((?:mån|tis|ons|tors|fre|lör|sön)\w*\s+)?(\d{1,2}\s+(?:jan|feb|mar|apr|maj|jun|jul|aug|sep|okt|nov|dec)\w*|\d{4}-\d{2}-\d{2})/i) || [])[0] || '';
  var kod = (text.match(/(?:upphämtningskod|hämtkod|hämtningskod|upplåsningskod|kod för att öppna|pickup code|pin-kod)\s*[:]?\s*(\d{4,8})/i) || [])[1] || '';
  var nr = paketNummer_(text);
  return {
    id: nr || msg.threadId,
    nr: nr,
    bolag: bolag.namn,
    lank: nr && bolag.lank ? bolag.lank + encodeURIComponent(nr) : '',
    handlare: handlare.trim(),
    status: status,
    datum: datum.replace(/\s+/g, ' ').trim().slice(0, 40),
    kod: kod,
    rubrik: amne.slice(0, 80),
    tid: Number(msg.internalDate) || 0,
    kalla: 'mejl'
  };
}

/** Paket ur mejlen (cache 15 min). Senaste mejlet per paket ger statusen; tidigare mejl fyller i saknade fält. */
function paketFranMejl_() {
  var fran = paketFran_();
  return cached_('paket:mejl3:' + fran.v, 900, function () {
    var lista = paketGmail_('messages?maxResults=40&q=' + encodeURIComponent(fran.q + ' ' + PAKET_AVS_)).messages || [];
    var per = {};
    lista.forEach(function (m) {
      var p;
      // Ett mejl ändras aldrig: tolkningen cachas per meddelande-id i 6 h, så bara nya mejl hämtas
      // i sin helhet (förut upp till 40 Gmail-anrop var 15:e minut).
      var ck = 'paket:m1:' + m.id, cache = CacheService.getScriptCache(), hit = cache.get(ck);
      if (hit) { p = JSON.parse(hit); }
      else {
        try { p = paketTolka_(paketGmail_('messages/' + m.id + '?format=full')); } catch (e) { p = undefined; }
        if (p !== undefined) { try { cache.put(ck, JSON.stringify(p), 21600); } catch (e) { /* för stor */ } }
        else p = null;
      }
      if (!p) return;
      var g = per[p.id];
      if (!g) { per[p.id] = p; return; }
      var ny = p.tid > g.tid ? p : g, gam = p.tid > g.tid ? g : p;
      ['nr', 'lank', 'handlare', 'datum', 'kod'].forEach(function (k) { if (!ny[k]) ny[k] = gam[k]; });
      per[p.id] = ny;
    });
    return Object.keys(per).map(function (k) { return per[k]; });
  });
}

function paketManuella_() {
  try { return JSON.parse(prop_('PAKET_MANUELLA') || '[]'); } catch (e) { return []; }
}

function paketDolda_() {
  try { return JSON.parse(prop_('PAKET_DOLDA') || '[]'); } catch (e) { return []; }
}

/** Feedblocket "paket": allt som är på väg, och levererade de senaste två dygnen. */
function feedPaket_() {
  if (!paketPa_()) return null;
  var dolda = paketDolda_();
  var mejl = [];
  var fel = null;
  try { mejl = paketFranMejl_(); } catch (e) { fel = String(e.message || e).slice(0, 120); }
  var perNr = {};
  mejl.forEach(function (p) { if (p.nr) perNr[p.nr] = p; });
  var manuella = paketManuella_().map(function (m) {
    var traff = perNr[m.nr];
    if (traff) { traff.namn = m.namn; traff.manuell = true; return null; }
    var bolag = PAKET_BOLAG_.filter(function (b) { return b.namn === m.bolag; })[0];
    return {
      id: m.nr, nr: m.nr, namn: m.namn || '', bolag: m.bolag || '', status: 'info', datum: '', kod: '', rubrik: '',
      lank: bolag && bolag.lank ? bolag.lank + encodeURIComponent(m.nr) : 'https://parcelsapp.com/sv/tracking/' + encodeURIComponent(m.nr),
      tid: m.tid || 0, kalla: 'manuell', manuell: true
    };
  }).filter(Boolean);
  var gransTid = Date.now() - 2 * 86400000;
  var alla = mejl.concat(manuella).filter(function (p) {
    return dolda.indexOf(p.id) < 0 && !(p.status === 'levererad' && p.tid < gransTid);
  });
  alla.sort(function (a, b) { return (PAKET_ORDNING_[a.status] - PAKET_ORDNING_[b.status]) || (b.tid - a.tid); });
  return { lista: alla.slice(0, 30), fel: fel, fran: paketFran_().v };
}

/** Launcherns action "paket": lägg till/ta bort spårningsnummer för hand, dölj ett paket. */
function feedPaketAndra_(params) {
  if (!paketPa_()) throw httpError_(403, 'Paketspårningen är avstängd (FEED_PAKET)');
  params = params || {};
  var op = String(params.op || '');
  var props = PropertiesService.getScriptProperties();
  var nr = String(params.nr || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 40);
  if (op === 'lagg') {
    if (nr.length < 6) throw httpError_(400, 'Ogiltigt spårningsnummer');
    var l = paketManuella_().filter(function (m) { return m.nr !== nr; });
    l.unshift({ nr: nr, namn: String(params.namn || '').slice(0, 40), bolag: String(params.bolag || '').slice(0, 20), tid: Date.now() });
    props.setProperty('PAKET_MANUELLA', JSON.stringify(l.slice(0, 30)));
  } else if (op === 'tabort') {
    props.setProperty('PAKET_MANUELLA', JSON.stringify(paketManuella_().filter(function (m) { return m.nr !== nr; })));
  } else if (op === 'fran') {
    // "idag" = från och med nu, annars antal dagar bakåt (1–60).
    var dagar = String(params.fran || '');
    props.setProperty('PAKET_FRAN', dagar === 'idag' ? 't:' + Date.now() : 'd:' + Math.max(1, Math.min(60, Number(dagar) || 21)));
  } else if (op === 'dolj') {
    var id = String(params.id || '').slice(0, 60);
    var d = paketDolda_().filter(function (x) { return x !== id; });
    d.unshift(id);
    props.setProperty('PAKET_DOLDA', JSON.stringify(d.slice(0, 100)));
  } else {
    throw httpError_(400, 'Okänd åtgärd');
  }
  return feedPaket_();
}

/** Kör en gång från skripteditorn efter uppdateringen, så att Google frågar om läsrätten till Gmail. */
function paketGodkannGmail() {
  var r = paketGmail_('profile');
  Logger.log('Gmail ok: ' + (r.messagesTotal || 0) + ' mejl');
}
