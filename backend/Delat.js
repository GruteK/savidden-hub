/**
 * Sådant som familjens launchers delar med varandra (Niklas 2026-12-29): lapparna (Lappar.js), inköpslistan (Inkop.js), temat (Tema.js), var musiken går att styra (Musik.js), högtalarna (Hogtalare.js), Samtals inställningar (Samtalval.js)
 * Niklas missade samtal (Missade.js) och vilka nyheter Niklas och Jessi har läst, ett ämne var så att bara den egna personens enheter väcks (Nyheter.js).
 *
 * Varje ämne är en fil i Drive, data/delat/<ämne>.json, med ett nummer (v) som höjs vid varje ändring. Launchern (sync/Delat.kt) frågar
 * efter numren med action "delat" och hämtar innehållet bara när numret är nytt. Enheter som följer ett ämne väcks dessutom med en push
 * när någon annan ändrat något. Pushen bär bara ämnet och numret, aldrig innehållet.
 *
 * Push kräver att google-services.json (FIREBASE_APP, se Brand.js) har med launchern. Annars frågar enheterna själva, ungefär var 15:e minut.
 *
 * Script Property DELAT_ENHETER: { enhetens id: { a: [ämnen], f: push-adress, t: senast anmäld } }
 */
var DELAT_AMNEN_ = Object.freeze({ lappar: 'lappar', inkop: 'inkop', tema: 'lappar', musik: 'lappar', hogtalare: 'lappar', samtalval: 'lappar',
  lastNiklas: 'lappar', lastJessi: 'lappar', missadeNiklas: 'lappar', listorNiklas: 'lappar', favoriter: 'lappar' });   // ämne -> delen i MOBIL_DELAR_ som krävs
// listorNiklas: Niklas kontaktlistor i Samtal (Kontakter.js)
// favoriter: favoriterna i Smarta hem (Favoriter.js)
var DELAT_LAUNCHER_ = 'se.grutek.launcher', DELAT_MAX_ = 12, DELAT_GLOM_MS_ = 60 * 86400000;

/** Filens id ligger i cachen (partFile_ i Store.js), så att den inte letas upp på namn vid varje ändring. */
function delatFil_(amne) { return partFile_({ cacheKey: 'delat:' + amne, dir: 'delat', name: amne + '.json' }); }

/** Ämnets sparade objekt, { v: 0 } innan något finns. Går filen inte att läsa blir det ett fel, aldrig en tom lista. */
function delatLas_(amne) {
  var cache = CacheService.getScriptCache(), hit = cache.get('delat:' + amne);
  if (hit) return JSON.parse(hit);
  var fil = delatFil_(amne);
  if (!fil) return { v: 0 };
  var o = driveJson_(fil);
  delatCacha_(amne, JSON.stringify(o));
  return o;
}

function delatCacha_(amne, text) {
  var cache = CacheService.getScriptCache();
  // Taket är 100 kB och å, ä och ö tar två. Ryms det inte läses filen från Drive i stället.
  try { if (text.length < 90000) { cache.put('delat:' + amne, text, 21600); return; } } catch (e) { /* för stort */ }
  cache.remove('delat:' + amne);
}

/**
 * Läser, ändrar och sparar ett ämne under lås, och väcker sedan de andra enheterna som följer det. Svarar med det sparade objektet.
 * Svarar fn false blev inget annorlunda: då sparas och skickas inget (enheter skickar om en ändring när svaret kom bort).
 * enhet = den som ändrade, och som därför inte ska väckas. lugn = ändringen ger ingen notis: pushen får då vänta tills telefonen
 * ändå är vaken. (Google sänker annars prioriteten för en app som väcks ofta utan att visa något.)
 */
function delatAndra_(amne, enhet, fn, lugn) {
  var lock = LockService.getUserLock(), o;
  if (!lock.tryLock(10000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    o = delatLas_(amne);
    if (fn(o) === false) return o;
    o.v = (Number(o.v) || 0) + 1;
    var text = JSON.stringify(o), fil = delatFil_(amne);
    var cache = CacheService.getScriptCache();
    cache.remove('delat:' + amne);   // går skrivningen fel ska nästa läsning gå till Drive
    if (fil) fil.setContent(text); else cache.put('id:delat:' + amne, dataFolder_('delat').createFile(amne + '.json', text, 'application/json').getId(), ID_TTL_);
    delatCacha_(amne, text);
  } finally { lock.releaseLock(); }
  delatVack_(amne, enhet, o.v, lugn);
  return o;
}

function delatEnheter_() { return hjalpLas_('DELAT_ENHETER', {}); }

/** Väcker de andra enheterna. Får aldrig stoppa ändringen, som redan är sparad. */
function delatVack_(amne, enhet, v, lugn) {
  try {
    var alla = delatEnheter_(), ut = Object.keys(alla).filter(function (id) { return id !== enhet && alla[id].f && alla[id].a.indexOf(amne) >= 0; })
      .map(function (id) { return { tel: id, lugn: !!lugn, data: { typ: 'delat', amne: amne, v: v } }; });
    if (ut.length) brandSkicka_(ut, alla);
  } catch (e) { console.error('Delat: ' + e.message); }
}

/** Enhetens id: det hubben själv vet för en enhet med egen nyckel, annars det enheten uppger (samma id som i Mobilkontroll). */
function delatEnhetId_(params, enhet) {
  var id = enhet ? enhet.id : String(params && params.enhet || '');
  if (!/^[0-9a-fA-F-]{36}$/.test(id)) throw httpError_(400, 'Ogiltig enhet');
  return id;
}

/**
 * Action "delat". params: { enhet, amnen: ['lappar'], f: push-adress, k: vilka push-värden enheten har }.
 * Svarar med ämnenas nummer { v: { lappar: 3 } } och push-värdena när enheten inte redan har dem. Tom lista = enheten följer inget längre.
 */
function feedDelat_(params, enhet) {
  params = params && typeof params === 'object' ? params : {};
  var id = delatEnhetId_(params, enhet), f = String(params.f || ''), delar = enhet && enhet.delar, v = {};
  var amnen = Object.keys(DELAT_AMNEN_).filter(function (a) {
    return Array.isArray(params.amnen) && params.amnen.indexOf(a) >= 0 && (!delar || delar.indexOf(DELAT_AMNEN_[a]) >= 0);
  });
  if (!/^[\w:.-]{60,400}$/.test(f)) f = '';
  var har = delatEnheter_()[id];
  if (amnen.length ? !har || har.f !== f || har.a.join() !== amnen.join() || Date.now() - har.t > 86400000 : har) {
    hjalpAndra_('DELAT_ENHETER', {}, function (alla) {
      Object.keys(alla).forEach(function (k) { if (k === id || f && alla[k].f === f || Date.now() - alla[k].t > DELAT_GLOM_MS_) delete alla[k]; });
      if (!amnen.length) return;
      if (Object.keys(alla).length >= DELAT_MAX_) throw httpError_(429, 'För många enheter');
      alla[id] = { a: amnen, f: f, t: Date.now() };
    });
  }
  amnen.forEach(function (a) { v[a] = Number(delatLas_(a).v) || 0; });
  var ut = { v: v }, push = amnen.length ? delatPush_() : null;
  if (push && push.k !== params.k) ut.push = push;
  return ut;
}

/** Värdena launchern behöver för att kunna ta emot push, eller null när Firebase inte är inställt för den. */
function delatPush_() {
  try { return prop_('FIREBASE_NYCKEL') ? fbPush_(null, DELAT_LAUNCHER_) : null; } catch (e) { return null; }
}
