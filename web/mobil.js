/* Mobilkontroll (Niklas 2026-12-25): uppdateringar, säkerhetskopior, egna widgetar och nya enheter. Bara ägaren,
 * servern kontrollerar varje anrop (backend/Mobil.js). Utseende, appar och mappar ändras som förut i GK Admin.
 * Korten ligger i <section data-view="launcher">. I en stapel är de inte direkta barn till sektionen. */
(function () {
  'use strict';
  /* Första bygget där launchern förstår dölj egna widgetar och tar den stora kopian. */
  var NY_APP = 265;
  /* Första bygget som förstår ett urval per enhet (PAR_BYGGE_ i Mobil.js). */
  var HUBB_APP = 268;
  /* Det en enhet kan få, samma id:n som MOBIL_DELAR_ i Mobil.js. */
  var DELAR = [
    ['el', 'El och elpris', 'även vad elen kostar'], ['sol', 'Solceller och batteri', 'även vad solelen är värd'], ['ekonomi', 'Ekonomi och budget'],
    ['hemmet', 'Lampor och smart hem', 'går att styra'], ['kameror', 'Kameror', 'livebild'], ['kalender', 'Kalendern från hubben'], ['paket', 'Paket'], ['recept', 'Recept'],
    ['luft', 'Luftkvalitet'], ['nyheter', 'Nyheter'], ['ronny', 'Ronnys dag och mat'], ['jobb', 'Jobb och övertid', 'skickas till hubben'],
    ['inkop', 'Inköpslista', 'gemensam för alla som har den'],
    ['lappar', 'Lappar till varandra', 'läsa och skriva'],
    ['enheter', 'Enheternas status', 'widget med batteri och bygge för alla enheter, väljs för sig'],
    ['installningar', 'Utseende och appsortering', 'från GK Launcher'], ['kopior', 'Säkerhetskopior', 'en per dygn']
  ];
  /* Ingår aldrig i Allt, måste kryssas i för just den enheten (MOBIL_VALJS_ i Mobil.js). */
  var VALJS = ['enheter'];
  var FORVAL = DELAR.map(function (d) { return d[0]; }).filter(function (id) { return VALJS.indexOf(id) < 0; });
  /* Det enheten får just nu. Utan eget urval: allt utom det som väljs för sig. */
  function delarna(p) { return p.delar || FORVAL; }
  function arForval(l) { return l.length === FORVAL.length && FORVAL.every(function (id) { return l.indexOf(id) >= 0; }); }
  var PLATTA = /pad|tab|platta|surf|\bopd\d{3,4}|\bsm-[tx]\d|\btb-?[a-z]?\d{3}/i;
  var C = null, D = null, HJ = null, HJVER = null, APPVER = null, TELVER = null, NYA = [], RONNYHUB = [], PROV = null, synlig = false, timer = null, upptagen = false;
  var oppenEnhet = '', kopiaEnhet = '', kopiaAntal = 5, utkast = {}, namnPa = {}, fraga = '', visad = null, visning = {}, visningKlar = false;
  var ruta = null;   // popupen med en enhets inställningar

  function $(id) { return document.getElementById(id); }
  /* Raden ligger högst upp: rulla fram den, annars syns varken fel eller frågor från korten längre ner. */
  function fel(t) {
    var f = $('mk-fel'); f.hidden = !t; f.textContent = t || '';
    if (ruta) { ruta.fel.textContent = t || ''; if (ruta.dlg.open) return; }
    if (window.HubByt) window.HubByt.sag(t, true);
    if (t) f.scrollIntoView({ block: 'center' });
  }
  /* Är inte kortet med raden framme (andra kort härifrån på Översikt) visas den överst på sidan. */
  function not(t) {
    var framme = !!HubKort.visad('launcher', 'mk1'), topp = $('mk-not-topp');
    $('mk-not').textContent = t || ''; topp.textContent = t || ''; topp.hidden = framme || !t;
    if (ruta) ruta.not.textContent = t || '';
    if (window.HubByt) window.HubByt.sag(t);
  }
  /* Medan någon skriver eller väljer ritas enheterna inte om. */
  function skriver() {
    var a = document.activeElement;
    if (document.querySelector('#mk-enheter .mk-ja')) return true;   // frågan i Installera nu får inte ritas bort
    return !!a && /^(INPUT|SELECT)$/.test(a.tagName) && ($('mk-enheter').contains(a) || !!ruta && ruta.dlg.contains(a));
  }
  /* Sparade uppgifter går att läsa men inte ändra: ett tryck kunde annars skicka gamla värden. Låset släpper när svaret kommit. */
  function sparad() { return !!(D && D.sparad); }
  function last() { return upptagen || sparad(); }
  function fri(b) { b.disabled = upptagen; b.classList.remove('mk-last'); return b; }
  function nod(tag, cls, barn) {
    var e = C.el(tag, cls);
    [].concat(barn || []).forEach(function (b) { if (b != null && b !== false) e.appendChild(typeof b === 'string' ? document.createTextNode(b) : b); });
    return e;
  }
  function knapp(text, cls, fn, av) {
    var b = C.el('button', 'knapp' + (cls ? ' ' + cls : ''), text);
    b.type = 'button'; b.disabled = !!av || last();
    if (sparad() && !av) b.classList.add('mk-last');
    b.addEventListener('click', fn);
    return b;
  }
  function valj(lista, varde, fn, namn) {
    var s = C.el('select');
    s.setAttribute('aria-label', namn);
    lista.forEach(function (v) { var o = C.el('option', null, v[1]); o.value = String(v[0]); s.appendChild(o); });
    s.value = String(varde); s.disabled = last();
    s.addEventListener('change', function () { fn(s.value); });
    return s;
  }
  function rad(etikett, ctl, info) {
    return nod('div', 'adm-inst', [nod('label', null, [etikett, info ? C.el('span', 'muted small mk-info', info) : null]), nod('div', 'adm-knappar', ctl)]);
  }
  function tid(iso) { var d = new Date(iso); return isNaN(d) ? '–' : d.toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' }); }
  function sedan(iso) {
    if (!iso) return 'aldrig';
    var m = Math.round((Date.now() - new Date(iso)) / 60000);
    return m < 2 ? 'nyss' : m < 60 ? m + ' min sedan' : m < 2160 ? Math.round(m / 60) + ' tim sedan' : Math.round(m / 1440) + ' dagar sedan';
  }
  function storlek(b) { return b > 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round((b || 0) / 1024)) + ' kB'; }
  function enhet(id) { return D.phones.filter(function (p) { return p.id === id; })[0] || null; }
  function namn(id) { var p = enhet(id); return p ? p.name : 'Okänd enhet'; }
  function arPlatta(p) { return PLATTA.test(p.model + ' ' + modell(p) + ' ' + p.name); }

  /* Telefonen anger "OnePlus CPH2653". Namnet slås upp i Googles enhetslista (tools/modellnamn.py), annars visas koden. */
  var MODELLER = {}, NAMN = {}, sokta = {}, listan = false;
  /* En modell som varken finns i modeller.json eller i det hubben sparat slås upp av hubben, en gång. */
  function slaUppModeller() {
    if (!listan || !D) return;
    var saknas = D.phones.map(function (p) { return p.model; }).concat(NYA.concat(RONNYHUB, HJ || []).map(function (n) { return n.modell; })).filter(function (m) {
      return m && !sokta[m] && !Object.prototype.hasOwnProperty.call(NAMN, m) && !Object.prototype.hasOwnProperty.call(MODELLER, m.replace(/^\S+\s+/, '')) && !/^google pixel/i.test(m);
    });
    if (!saknas.length) return;
    saknas.forEach(function (m) { sokta[m] = true; });
    C.api('mobil', { gor: 'modeller', modeller: saknas }).then(function (s) { NAMN = s.modeller || {}; ritaNya(); ritaEnheter(); }).catch(function () {});   // utan svar visas koden
  }
  function modell(p) {
    var hel = String(p.model || ''), kod = hel.replace(/^\S+\s+/, '');
    var namn = Object.prototype.hasOwnProperty.call(MODELLER, kod) ? MODELLER[kod] : Object.prototype.hasOwnProperty.call(MODELLER, hel) ? MODELLER[hel] : '';
    return namn || (Object.prototype.hasOwnProperty.call(NAMN, hel) && NAMN[hel]) || hel || 'Okänd modell';
  }
  /* Egna ritade bilder i web/enheter. Alla visas i samma ruta. En modell utan bild får telefon.svg eller platta.svg. */
  var BILDER = [[/pixel 10 pro xl$/i, 'pixel-10-pro-xl'], [/oneplus 13$/i, 'oneplus-13'], [/oneplus pad go$/i, 'oneplus-pad-go']];
  function bild(p) {
    var m = modell(p), t = BILDER.filter(function (b) { return b[0].test(m); })[0];
    var i = C.el('img'); i.alt = ''; i.src = 'enheter/' + (t ? t[1] : arPlatta(p) ? 'platta' : 'telefon') + '.svg?v=1';
    return nod('span', 'mk-bild', i);
  }
  function batteri(p) {
    if (p.battery == null) return C.el('span', null, '–');
    var niva = Math.max(0, Math.min(100, p.battery)), fyll = C.el('span', niva <= 15 ? 'lag' : niva <= 30 ? 'halv' : null);
    fyll.style.width = niva + '%';
    return nod('span', 'mk-batt', [nod('span', 'mk-cell', fyll), p.battery + ' %']);
  }
  function fakta(rubrik, varde, under) {
    return nod('span', 'mk-fakta', [C.el('span', 'mk-rubrik', rubrik), nod('span', 'mk-varde', varde), under || null]);
  }
  function version(kod, d) { var v = (d || D).versions.filter(function (x) { return x.versionCode === kod; })[0]; return v ? v.versionName + ' (b' + kod + ')' : 'b' + kod; }

  /* Två tryck i stället för window.confirm (Niklas 2026-12-27): knappen eller listan byts på plats mot en knapp som säger vad som händer.
     Den går tillbaka själv efter tio sekunder. Ett dubbelklick räknas inte som ett ja. */
  function bekrafta(e, ja, info, fn) {
    var start = Date.now(), k = knapp('', 'mk-ja', function () { if (Date.now() - start < 500) return; ater(); fn(); }), t = setTimeout(ater, 10000);
    function ater() { clearTimeout(t); var fokus = document.activeElement === k; k.remove(); e.hidden = false; if (fokus) e.focus({ preventScroll: true }); }
    fri(k).append(C.el('strong', null, ja), C.el('span', null, info));
    k.addEventListener('keydown', function (x) { if (x.key === 'Escape') { x.stopPropagation(); ater(); } });
    e.before(k); e.hidden = true; k.focus({ preventScroll: true });
  }

  function ta(svar) {
    if (svar && svar.nya) NYA = svar.nya;
    if (svar && svar.ronnyhub) RONNYHUB = svar.ronnyhub;
    if (svar && svar.mobil) D = svar.mobil;
    if (svar && svar.hjalp) { HJ = svar.hjalp; HJT = 0; }
    if (svar && svar.modeller) NAMN = svar.modeller;
    byggen();
    if (svar && svar.mobil) spara();
  }
  /* Launchern hör sällan av sig med släckt skärm. Fjärrhjälp på samma enhet vet vilket bygge som är inlagt, så det högsta numret gäller. */
  function byggen() {
    if (D && HJ) D.phones.forEach(function (p) {
      var har = harAppar(hjalpEnhet(p))['se.grutek.launcher'] || 0;
      if (p.versionCode && har > p.versionCode) p.versionCode = har;
    });
    ritaSpar();
  }
  /* ---------- Sparat till nästa gång (Niklas 2026-12-30) ---------- */
  /* Sidan ritas direkt ur det som visades sist, sedan byts det som ändrats. Launcherns lista tar flera sekunder att hämta. Bara namngivna
     fält sparas: aldrig platser, nycklar eller nya enheters koder. D.sparad = när uppgifterna hämtades, saknas på ett färskt svar. */
  var SPAR_NYCKEL = 'hub:mobil', sparTimer = null, HJT = 0, BACK = null, backendSparad = false;   // HJT: när en sparad HJ hämtades, 0 = färsk
  var TELFALT = ['id', 'name', 'ownName', 'model', 'seen', 'battery', 'charging', 'sekundar', 'felsok', 'franko', 'egen', 'versionCode', 'appVersion', 'android', 'channel', 'standard', 'update', 'delar', 'ownWidgets', 'backupRequested', 'restoring', 'appen', 'appenUt', 'telefon', 'telefonUt', 'prio'];
  var HJFALT = ['id', 'namn', 'grupp', 'modell', 'status', 'av', 'kanal', 'sedd', 'lage', 'kand', 'styr', 'rh'];
  function spara() {
    clearTimeout(sparTimer);
    sparTimer = setTimeout(function () {
      // Ett svar som kom efter utloggningen får inte lägga tillbaka något
      if (!D || !localStorage.getItem('hub:token') || localStorage.getItem('hub:agare') !== '1') return;
      var d = plocka(D, ['stable', 'betaTill', 'policy', 'pending']), namnen = {};
      d.phones = D.phones.map(function (p) { return plocka(p, TELFALT); });
      d.versions = D.versions.map(function (v) { return plocka(v, ['versionCode', 'versionName', 'updated', 'notes']); });
      d.backups = D.backups.map(function (b) { return plocka(b, ['id', 'deviceId', 'created', 'name', 'size', 'summary']); });
      D.phones.concat((HJ || []).map(function (e) { return { model: e.modell }; })).forEach(function (p) { var m = modell(p); if (p.model && m !== p.model) namnen[p.model] = m; });
      try {
        localStorage.setItem(SPAR_NYCKEL, JSON.stringify({ t: D.sparad || Date.now(), d: d, ht: HJT || Date.now(), hj: HJ && HJ.map(function (e) { return plocka(e, HJFALT); }), hv: HJVER, av: APPVER, tv: TELVER, rh: RONNYHUB, namn: namnen, back: BACK }));
      } catch (e) { /* fullt */ }
    }, 800);
  }
  /* Svarar true när det finns något att rita. */
  function lasSparat() {
    if (D) return true;
    var s = null;
    try { s = JSON.parse(localStorage.getItem(SPAR_NYCKEL) || 'null'); } catch (e) { /* trasig */ }
    if (!s || !s.d || !Array.isArray(s.d.phones) || !Array.isArray(s.d.versions) || !Array.isArray(s.d.backups)) return false;
    D = s.d; D.sparad = s.t; D.policy = D.policy || {};
    if (!HJ && s.hj) { HJ = s.hj; HJT = s.ht; }
    HJVER = HJVER || s.hv; APPVER = APPVER || s.av; TELVER = TELVER || s.tv; BACK = BACK || s.back;
    if (!RONNYHUB.length) RONNYHUB = s.rh || [];
    NAMN = Object.assign({}, s.namn, NAMN);
    return true;
  }
  function minnsBackend(b) { if (b && !b.error && b.liveSha && b.github) { BACK = { liveSha: b.liveSha, github: plocka(b.github, ['sha', 'msg']) }; spara(); } }
  /* Uppdateringsknapparnas ikon snurrar så länge sparade uppgifter visas och de nya är på väg. */
  function snurra(pa) { ['gk0', 'mk3'].forEach(function (id) { var k = HubKort.visad('launcher', id), i = k && k.querySelector('.kort-ny'); if (i) i.classList.toggle('snurrar', pa); }); }

  /* ---------- Rullande text där något ändrats (Niklas 2026-12-30) ---------- */
  /* rull(element, nyckel) märker en uppgift. Efter varje omritning jämför rulla(host) med det som stod förut: det gamla rullar ut uppåt och
     det nya in underifrån. Kopiorna ligger ovanpå, så korten läggs aldrig ut på nytt av rörelsen. */
  var RULL = {}, lugn = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  function rull(e, nyckel) { if (e) e.dataset.rull = nyckel; return e; }
  function rullRad(r, id) {
    r.querySelectorAll('.mk-fakta').forEach(function (f) { var n = id + ':' + f.firstChild.textContent; rull(f.children[1], n); rull(f.children[2], n + ':u'); });
    return r;
  }
  function rulla(host) {
    var nr = 0, nu = performance.now(), spel = [];   // rörelserna startar sist: att läsa offsetParent mellan dem lade ut sidan på nytt varje gång
    host.querySelectorAll('[data-rull]').forEach(function (e) {
      var n = e.dataset.rull, forr = RULL[n], text = e.textContent;
      if (forr && forr.text === text) {
        // Två svar kom tätt och ritade om mitt i rörelsen: den fortsätter där den var
        if (forr.fran && nu - forr.start < forr.vanta + RULL_MS) spel.push([e, forr, nu - forr.start]);
        return;
      }
      var ny = RULL[n] = { text: text, kopia: e.cloneNode(true) };
      if (!forr || lugn.matches || document.hidden || !e.animate || !e.offsetParent) return;
      ny.fran = forr.kopia; ny.start = nu; ny.vanta = Math.min(nr++ * 35, 420);
      spel.push([e, ny, 0]);
    });
    spel.forEach(function (x) { spela(x[0], x[1], x[2]); });
  }
  var RULL_MS = 480;
  function spela(e, r, vid) {
    var lager = C.el('span', 'rull-lager'), ut = r.fran.cloneNode(true), inn = e.cloneNode(true), val = { duration: RULL_MS, delay: r.vanta, easing: 'cubic-bezier(.3,.7,.2,1)', fill: 'both' };
    lager.setAttribute('aria-hidden', 'true');
    e._utanHojd = true;   // kort.js
    lager.append(ut, inn); e.appendChild(lager); e.classList.add('rullar');
    var a = ut.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(-100%)', opacity: 0 }], val), b = inn.animate([{ transform: 'translateY(100%)', opacity: 0 }, { transform: 'none', opacity: 1 }], val);
    a.currentTime = b.currentTime = vid;
    b.onfinish = function () { lager.remove(); e.classList.remove('rullar'); };
  }

  /* ---------- Senaste versionerna i Bygge och backend (Niklas 2026-12-27) ---------- */
  /* Neongrönt med bock när alla enheter på spåret har versionen. alla: [{ namn, har, sen }], mal: numret som krävs. */
  function sparRad(etikett, varde, mal, alla, tomt) {
    var kvar = (alla || []).filter(function (x) { return !(x.har >= (x.mal || mal)); }), klar = !!mal && !!alla && alla.length > 0 && !kvar.length, under = tomt;
    if (mal && alla && alla.length) {
      under = klar ? 'finns på ' + (alla.length === 1 ? alla[0].namn : alla.length === 2 ? 'båda enheterna' : 'alla ' + alla.length + ' enheter')
        : (alla.length > 1 ? alla.length - kvar.length + ' av ' + alla.length + ' enheter, ' : '') + 'saknas på ' + kvar.map(function (x) { return x.namn; }).join(', ') + (kvar.every(function (x) { return x.sen; }) ? ', som får den ett dygn senare' : '');
    }
    var v = C.el('div', 'value' + (klar ? ' mk-klar' : ''), varde);
    if (klar) v.appendChild(bock());
    return nod('div', 'card', [C.el('div', 'label', etikett), rull(v, 'spar:' + etikett), under ? rull(C.el('div', 'sub', under), 'spar:' + etikett + ':u') : null]);
  }
  function bock() {
    var ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('role', 'img'); s.setAttribute('aria-label', 'klart');
    p.setAttribute('d', 'M4 12.5l5.5 5.5L20 6.5'); s.appendChild(p);
    return s;
  }
  /* Ett extra konto på samma platta delar app med ägarens konto och räknas inte för sig */
  function telefoner() {
    function modellen(p) { return String(p.model).trim().toLowerCase(); }
    return D.phones.filter(function (p) { return !p.franko && !(p.sekundar && D.phones.some(function (q) { return !q.sekundar && modellen(q) === modellen(p); })); });
  }
  function ritaSpar() {
    ritaAppen();
    var h = $('mk-spar');
    if (!h || !C) return;
    var tel = D && telefoner();
    var hj = HJ && HJ.filter(function (e) { return e.status === 'godkand'; });
    function app(e, paket) { return Number(harAppar(e)[paket]) || 0; }
    function spar(stabil) { return tel && tel.filter(function (p) { return (p.channel === 'stabil') === stabil; }).map(function (p) { return { namn: p.name, har: p.versionCode || 0 }; }); }
    function apk(etikett, stabil) {
      var mal = D && (stabil ? D.stable : D.versions[0] && D.versions[0].versionCode) || 0;
      return sparRad(etikett, mal ? version(mal) : '–', mal, spar(stabil), !D ? null : !mal ? (stabil ? 'inget bygge är stabilt än' : 'inget bygge i Drive') : 'ingen enhet på ' + (stabil ? 'Stabil' : 'Beta'));
    }
    var hjalp = tel && hj && hj.map(function (e) {
      var p = tel.filter(function (x) { return hjalpEnhet(x) === e; })[0];
      return { namn: p ? p.name : e.namn || modell({ model: e.modell }), har: app(e, 'se.grutek.hjalp'), sen: e.grupp !== 'vara' && e.kanal !== 'beta' };
    }).concat(tel.filter(function (p) { var e = hjalpEnhet(p); return !e || e !== 'flera' && e.status !== 'godkand'; }).map(function (p) { return { namn: p.name, har: 0 }; }));
    var rader = [apk('Senaste stabila APK', true), apk('Senaste beta-APK', false),
      sparRad('Senaste Fjärrhjälp', HJVER ? 'Fjärrhjälp 1.' + HJVER.kod : '–', HJVER && HJVER.kod, hjalp, 'enheterna hämtar den själva')];
    // Savidden-appen och Samtal räknas bara på enheter där de är ikryssade (Niklas 2026-12-27)
    if (D) [SAVIDDEN, SAMTAL].forEach(function (a) {
      if (!D.phones.some(function (p) { return p[a.falt] !== undefined; })) return;
      var v = a.ver(), med = tel.filter(function (p) { return p[a.falt] && a.kan(p); }), harApp = function (p) { var e = hjalpEnhet(p); return e && e !== 'flera' ? app(e, a.paket) : 0; };
      var kort = sparRad('Senaste ' + a.namn, v ? a.namn + ' 1.' + v.kod : '–', v && v.kod, hj && med.map(function (p) { return { namn: p.name, har: harApp(p) }; }), 'ingen enhet är ikryssad');
      var efter = hj && v ? med.filter(function (p) { return harApp(p) < v.kod; }) : [];
      if (efter.length) kort.append(C.el('div', 'sub', 'Läggs in när skärmen har varit släckt några minuter, med wifi.'), knapp('Uppdatera nu', null, function () { appenNu(efter, a); }));
      rader.push(kort);
    });
    // Ronnys Hub visas först när Ronnys platta finns bland enheterna, och jämförs med plattans egen kanal
    var ronny = (hj || []).filter(function (e) { return e.grupp === 'ronny'; });
    if (ronny.length) {
      window.HubHjalp.hamtaRonny(ronnyHamtad);
      var mal = ronny.map(function (e) { var v = window.HubHjalp.ronnyMal(e); return v ? v.kod : 0; }), hogst = Math.max.apply(null, mal);
      rader.push(sparRad(ronny.some(function (e) { return e.kanal === 'beta'; }) ? 'Ronnys Hub, beta' : 'Ronnys Hub, stabil', hogst ? '1.0.' + hogst : '–', hogst,
        ronny.map(function (e, i) { return { namn: e.namn || 'Ronnys platta', har: app(e, 'se.ronnyhub.launcher'), mal: mal[i] }; }), 'versionen är inte hämtad än'));
    }
    var ny = nod('div', null, rader);
    if (h._html === ny.innerHTML && h.firstChild) return;   // inte innerHTML i h: där kan texten hålla på att rulla
    h._html = ny.innerHTML;
    h.replaceChildren.apply(h, rader); rulla(h);
  }
  function gor(params, klart) {
    if (upptagen) return Promise.resolve();
    upptagen = true; fel(''); not('Sparar…'); rita();
    return C.api('mobil', params).then(function (s) { ta(s); not(klart || ''); return s; })
      .catch(function (e) { not(''); fel(e.message); })
      .then(function (s) { upptagen = false; rita(); return s; });
  }

  /* ---------- Vad en enhet får ---------- */
  /* Kryssrutor för urvalet. Det du kryssar ligger kvar i utkast[nyckel] tills det sparas, även om kortet ritas om. */
  function kryss(nyckel, vem) {
    var v = utkast[nyckel];
    return nod('div', 'mk-delar', DELAR.map(function (d) {
      var c = C.el('input'); c.type = 'checkbox'; c.checked = v.indexOf(d[0]) >= 0; c.disabled = last();
      c.addEventListener('change', function () { utkast[nyckel] = DELAR.map(function (x) { return x[0]; }).filter(function (id) { return id === d[0] ? c.checked : utkast[nyckel].indexOf(id) >= 0; }); });
      var l = nod('label', null, [c, nod('span', null, [d[1], d[2] ? C.el('span', 'muted small', ' ' + d[2]) : null])]);
      c.setAttribute('aria-label', d[1] + ' till ' + vem);
      return l;
    }));
  }
  function delText(delar) {
    if (!delar || arForval(delar)) return 'Allt utom enheternas status';
    if (delar.length === DELAR.length) return 'Allt';
    if (!delar.length) return 'Inget, bara uppdateringar av launchern';
    return DELAR.filter(function (d) { return delar.indexOf(d[0]) >= 0; }).map(function (d) { return d[1]; }).join(', ');
  }
  /* Delarna som märken: ifyllda synkas, streckade gör det inte. */
  function marken(p) {
    return nod('div', 'mk-marken', DELAR.map(function (d) {
      var pa = delarna(p).indexOf(d[0]) >= 0;
      return nod('span', pa ? 'pa' : null, [d[1], pa ? null : C.el('span', 'mk-dold', ' synkas inte')]);
    }));
  }
  /* Androidappen Savidden (app/): en egen produkt, skild från launcherns widgetar och synkval (Niklas 2026-12-27). Urkryssad tills ägaren väljer den.
     Fjärrhjälp lägger in den och sköter uppdateringarna när skärmen är släckt. Bara en version, ingen Stabil och Beta. */
  var SAVIDDEN = { id: 'savidden', namn: 'Savidden', rubrik: 'Savidden-appen', falt: 'appen', paket: 'se.grutek.savidden', hjalp: 20, ver: function () { return APPVER; }, kan: function () { return true; },
    om: 'Hubben som egen app på enheten. Hör inte ihop med GK Launcher eller det som synkas ovanför.' };
  /* Telefonappen i launcherns design (gk-launcher, telefon/, Niklas 2027-01-01), frivillig per enhet. Bara på telefoner. */
  var SAMTAL = { id: 'telefon', namn: 'Samtal', rubrik: 'Telefonappen Samtal', falt: 'telefon', paket: 'se.grutek.telefon', hjalp: 27, ver: function () { return TELVER; }, kan: function (p) { return !arPlatta(p); },
    om: 'Favoriter, samtalslogg, kontakter och knappsats i samma utseende som GK Launcher. Enhetens vanliga telefonapp tar fortfarande emot och sköter samtalen.' };
  /** Enheterna får appen nästa gång Fjärrhjälp frågar hubben, även med skärmen tänd. En i taget, eftersom hubben sparar valet för varje. */
  function appenNu(enheter, a) {
    enheter.reduce(function (kedja, p) { return kedja.then(function (ok) { return ok && gor({ gor: 'appenNu', app: a.id, device: p.id }, 'Skickat. Appen byts inom ett par minuter om enheten är på och har wifi. Är den öppen stängs den.'); }); }, Promise.resolve(true));
  }
  function appGrupp(p, a) {
    var r = appRad(p, null, a);
    if (!r) return null;
    var g = grupp(a.rubrik, [C.el('p', 'muted small', a.om)].concat(r), 'hel');
    g.classList.add('mk-appen');
    return g;
  }
  /* ---------- Avinstallera, installera om och återställ (Niklas 2027-01-01) ----------
     "logga alla inställningar, men installera utan inställningar, när det fungerar kan man pröva att återställa inställningarna igen".
     Fjärrhjälp gör det från 1.28 (Om.java), hubben minns läget i APP_OM. Samtals inställningar sparas bara på telefonen, utan nummer. */
  var OMHJALP = 28, OMKOPIA = 24, FORSVINNER = {
    telefon: 'Kategorierna, dina egna listor och inställningarna i appen försvinner. Kontakterna och samtalsloggen ligger i telefonen och rörs inte.',
    savidden: 'Du behöver logga in igen, och ordningen på korten blir som från början. Allt i hubben finns kvar.'
  };
  /** En liten ruta med kryss i hörnet. knappar: [text, klass, funktion]. */
  function fragaRuta(rubrik, stycken, knappar) {
    var d = C.el('dialog', 'rc-dlg mk-fraga'), h = C.el('h2', null, rubrik), x = C.el('button', 'kp-stang', '×');
    h.id = 'mk-fraga-rubrik'; d.setAttribute('aria-labelledby', h.id);
    x.type = 'button'; x.setAttribute('aria-label', 'Stäng'); x.addEventListener('click', function () { d.close(); });
    d.append(nod('div', 'mk-dlg-topp', [h, x]), nod('div', 'mk-fraga-text', stycken.filter(Boolean).map(function (s) { return C.el('p', null, s); })),
      nod('div', 'adm-knappar', knappar.concat([['Avbryt', '', null]]).map(function (k) { return knapp(k[0], k[1], function () { d.close(); if (k[2]) k[2](); }); })));
    d.addEventListener('click', function (ev) { if (ev.target === d) d.close(); });
    d.addEventListener('close', function () { d.remove(); });
    document.body.appendChild(d); d.showModal();
  }
  function appOm(p, a, vad, klart, utan) { return gor({ gor: 'appOm', app: a.id, device: p.id, vad: vad, utan: !!utan }, klart); }
  function fragaBort(p, a, lage, satt) {
    var kan = lage['se.grutek.hjalp'] >= OMHJALP, behall = ['Behåll appen', '', function () { satt(false); }];
    fragaRuta('Avinstallera ' + a.namn + ' också?', [
      kan ? a.namn + ' tas bort från ' + p.name + '. ' + FORSVINNER[a.id] : 'Att avinstallera härifrån kräver Fjärrhjälp 1.' + OMHJALP + ' på ' + p.name + '. Den kommer av sig själv.',
      'Behåller du appen ligger den kvar som den är, men får inga fler uppdateringar.'
    ], kan ? [['Avinstallera', 'fara', function () { appOm(p, a, 'bort', 'Skickat. ' + a.namn + ' avinstalleras inom ett par minuter om enheten är på och har wifi.'); }], behall] : [behall]);
  }
  function fragaOm(p, a, utan, gammal) {
    var tel = a.id === 'telefon';
    fragaRuta('Installera om ' + a.namn + '?', [
      tel && !utan ? 'Först sparas inställningarna, kategorierna och dina egna listor på telefonen. Sedan avinstalleras appen och läggs in helt ren. Fungerar den kan du trycka på Återställ inställningar här.'
        : a.namn + ' avinstalleras och läggs in helt ren. ' + (tel ? 'Inget sparas. ' : '') + FORSVINNER[a.id],
      tel && !utan ? 'Det här sparas inte: nummer du har märkt som jobb eller privat, och vilket SIM och nummer som används för varje kontakt. Kontakterna och samtalsloggen rörs inte.' : null,
      gammal ? 'Från Samtal 1.' + OMKOPIA + ' går inställningarna att spara först och återställa efteråt.' : null,
      'Android frågar om appens behörigheter igen när den öppnas på ' + p.name + '.'
    ], [['Installera om', 'prim', function () { appOm(p, a, 'om', 'Skickat. Det tar ett par minuter om enheten är på och har wifi.', utan); }]]);
  }
  /** Raden under krysset: knappen Installera om, hur det går och Återställ inställningar. */
  function omRad(p, a, e, lage, har, vald) {
    var r = e && e.om && e.om[a.id], nu = Date.now(), tel = a.id === 'telefon', namn = a.namn;
    if (r && r.d !== p.id) r = null;
    if (!(lage['se.grutek.hjalp'] >= OMHJALP)) return null;
    var vantar = r && r.n && !r.svar && nu - r.n < (r.ut ? 300000 : 900000), text = '', knappar = [], kan = vald && har;
    if (vantar) text = !r.ut ? 'Väntar på att enheten hämtar uppdraget.' : { bort: namn + ' avinstalleras …', om: namn + ' installeras om …', ater: 'Inställningarna återställs …' }[r.gor];
    else if (r && r.n && !r.svar && r.gor !== 'behall') text = r.ut ? 'Enheten har inte svarat hur det gick.' : 'Enheten hämtade inte uppdraget i tid. Den måste vara på och ha wifi.';
    else if (r && r.svar && !r.ok && !(r.gor === 'om' && r.vila && !r.forut && har)) text = 'Det gick inte: ' + r.text + '.';
    else if (r && r.svar && r.gor === 'om' && (r.sparat || r.vila)) text = namn + ' är installerad utan inställningar. ' + (r.sparat ? 'Prova den först. Listorna från hubben väntar tills du har valt.' : 'Listorna från hubben väntar.');
    else if (r && r.svar && r.gor === 'ater') text = 'Inställningarna är återställda. Blir det fel igen kan du installera om, så är appen ren på nytt.';
    else if (r && r.svar && r.gor === 'bort' && !har) text = namn + ' är avinstallerad.';
    if (!vantar) {
      if (r && r.sparat && har) knappar.push(knapp('Återställ inställningar', 'prim', function () { appOm(p, a, 'ater', 'Skickat. Appen startar om med dina inställningar inom ett par minuter.'); }));
      if (r && (r.sparat || r.vila) && har) knappar.push(knapp('Behåll ren app', null, function () { var k = this; bekrafta(k, 'Ja, behåll den ren', r.sparat ? 'De sparade inställningarna går inte att återställa sedan.' : 'Listorna från hubben hämtas igen.', function () { appOm(p, a, 'behall', 'Sparat. Listorna från hubben hämtas igen.'); }); }));
      if (kan) knappar.push(knapp('Installera om…', null, function () { fragaOm(p, a, tel && har < OMKOPIA, tel && har < OMKOPIA); }));
      if (kan && tel && r && r.svar && !r.ok && r.gor === 'om' && !r.sparat) knappar.push(knapp('Installera om utan att spara…', null, function () { fragaOm(p, a, true); }));
    }
    return text || knappar.length ? nod('div', 'mk-sida mk-om', [text ? C.el('span', 'muted small', text) : null].concat(knappar)) : null;
  }
  /** Krysset, versionen och Uppdatera nu. etikett: enhetens namn när raden står för sig själv. */
  function appRad(p, etikett, a) {
    var vald = p[a.falt], VER = a.ver(), utskick = p[a.falt + 'Ut'];
    if (vald === undefined || !a.kan(p) || p.franko || p.sekundar) return null;
    var e = hjalpEnhet(p), lage = e && e.status === 'godkand' ? harAppar(e) : {}, har = Number(lage[a.paket]) || 0;
    var text = har ? 'Version 1.' + har + ' är installerad.' + (vald ? ' Fjärrhjälp håller den uppdaterad.' : ' Kryssa i för att Fjärrhjälp ska hålla den uppdaterad.')
      : !vald ? 'Inte vald. Kryssa i så lägger Fjärrhjälp in den.'
      : !lage['se.grutek.hjalp'] ? 'Kräver Fjärrhjälp på enheten.'
      : lage['se.grutek.hjalp'] < a.hjalp ? 'Väntar på Fjärrhjälp 1.' + a.hjalp + '.' : 'Läggs in när skärmen är släckt och enheten har wifi.';
    // En nyare version finns: vad den väntar på, och knappen som inte väntar på att skärmen släcks
    var ny = vald && VER && har < VER.kod && lage['se.grutek.hjalp'] >= a.hjalp, u = utskick && ny && utskick.k === VER.kod && utskick.n > 0 ? utskick : null;
    if (ny && har) text = 'Version 1.' + har + ' är installerad.';
    var vantar = ny && nod('div', 'mk-sida', [
      C.el('span', 'muted small', 'Version 1.' + VER.kod + (u ? ' har skickats ' + (u.n === 1 ? 'en gång' : u.n + ' gånger') + (u.t ? ', senast ' + C.hhmm(u.t) : '') + ', men enheten har inte svarat att den är inne.' : ' läggs in när skärmen har varit släckt några minuter' + (p.prio && p.channel !== 'stabil' ? ', eller direkt när ADB är på.' : '.'))),
      knapp('Uppdatera nu', null, function () { appenNu([p], a); })
    ]);
    var c = C.el('input'); c.type = 'checkbox'; c.checked = vald; c.disabled = last();
    c.setAttribute('aria-label', a.rubrik + ' på ' + p.name);
    function satt(pa) { return gor({ gor: 'appen', app: a.id, device: p.id, pa: pa }, pa ? 'Sparat. Appen läggs in när skärmen är släckt.' : 'Sparat. Appen ligger kvar på enheten men uppdateras inte mer.'); }
    c.addEventListener('change', function () {
      if (c.checked || !har) { satt(c.checked); return; }
      c.checked = true;   // krysset ändras först när du har svarat
      if (!last()) fragaBort(p, a, lage, satt);
    });
    var om = omRad(p, a, e, lage, har, vald);
    return [nod('div', etikett ? 'sv-enhet' : 'mk-delar', [nod('label', null, [c, nod('span', null, [C.el(etikett ? 'b' : 'span', null, etikett || 'Ska finnas på enheten'), C.el('span', 'muted small', ' ' + text)])])]), vantar || null, om];
  }
  /* Korten Telefoner på sidorna Savidden-appen och Samtal-appen: samma kryss som i enhetens ruta. */
  function ritaAppen() {
    ritaAppkort(SAVIDDEN, 'sv-telefoner', 'savidden', 'sv3');
    ritaAppkort(SAMTAL, 'sa-telefoner', 'samtalsappen', 'sa2');
  }
  function ritaAppkort(a, host, flik, kort) {
    var h = $(host), VER = a.ver();
    if (!h || !C || !D || !HubKort.visad(flik, kort) || h.querySelector('.mk-ja')) return;   // en bekräftelse är framme
    var rader = telefoner().map(function (p) { var r = appRad(p, p.name, a); return r && nod('div', 'sv-rad', r); }).filter(Boolean);
    if (!rader.length) rader = [C.el('p', 'muted small', 'Ingen enhet går att välja än.')];
    if (VER) rader.unshift(C.el('p', 'muted small', 'Senaste versionen är 1.' + VER.kod + '. Fjärrhjälp lägger in den på enheterna du kryssar i.'));
    function bild(l) { return l.map(function (r) { return r.outerHTML + Array.prototype.map.call(r.querySelectorAll('input'), function (i) { return i.checked; }).join(); }).join(''); }
    if (bild(Array.prototype.slice.call(h.children)) !== bild(rader)) h.replaceChildren.apply(h, rader);
  }
  function synkGrupp(p) {
    if (p.delar === undefined) return grupp('Synkas från hubben', [C.el('p', 'muted small', 'Allt. Publicera backend först, i kortet Bygge och backend. Sedan går det att välja.')], 'hel');
    if (p.franko) return grupp('Synkas från hubben', [C.el('p', 'muted small', 'Inget. Enheten kopplas från, och det hämtade raderas när den synkar nästa gång.')], 'hel');
    var gammal = p.versionCode && p.versionCode < HUBB_APP, nu = delarna(p), antal = nu.length;
    if (!utkast[p.id]) return grupp('Synkas från hubben', [
      nod('div', 'mk-sida', [
        C.el('span', 'mk-varde', !antal ? 'Inget, bara uppdateringar av launchern' : antal === DELAR.length ? 'Allt' : antal + ' av ' + DELAR.length + ' delar'),
        gammal ? C.el('span', 'muted small', 'Kräver bygge ' + HUBB_APP + ' eller nyare för att ändra') : knapp('Ändra', null, function () { utkast[p.id] = nu.slice(); ritaEnheter(); })
      ]),
      marken(p)
    ], 'hel');
    function satt(v) { utkast[p.id] = v; ritaEnheter(); }
    return grupp('Välj vad som synkas till ' + p.name, [
      kryss(p.id, p.name),
      nod('div', 'mk-sida', [
        nod('div', 'adm-knappar', [knapp('Allt', null, function () { satt(FORVAL.slice()); }), knapp('Inget', null, function () { satt([]); })]),
        nod('div', 'adm-knappar', [
          knapp('Avbryt', null, function () { delete utkast[p.id]; ritaEnheter(); }),
          knapp('Spara', 'prim', function () {
            var v = utkast[p.id]; delete utkast[p.id];
            gor({ gor: 'delar', device: p.id, delar: arForval(v) ? null : v }, 'Sparat. Det bortvalda raderas på enheten vid nästa synk.').then(function () {
              // En äldre backend i launchern känner inte till delen och släpper den utan att säga till
              var ny = enhet(p.id);
              var saknas = ny ? DELAR.filter(function (d) { return v.indexOf(d[0]) >= 0 && delarna(ny).indexOf(d[0]) < 0; }) : [];
              if (saknas.length) fel(saknas[0][1] + ' kunde inte väljas. Publicera backend i kortet Bygge och backend, och välj sedan igen.');
            });
          })
        ])
      ])
    ], 'hel');
  }
  /* Senaste position, om enheten tappas bort. Slås bara på på enheten. Kartan öppnas först när man trycker, så inget skickas till Google innan dess. */
  function platsGrupp(p) {
    var l = p.plats;
    if (sparad()) return grupp('Senaste position', [C.el('p', 'muted small', 'Hämtar positionen …')], 'hel');
    if (l === undefined) return grupp('Senaste position', [C.el('p', 'muted small', 'Publicera backend först, i kortet Bygge och backend.')], 'hel');
    if (!l) return grupp('Senaste position', [C.el('p', 'muted small', 'Delas inte. Slås på på enheten, under Inställningar, System, Senaste position.')], 'hel');
    var a = C.el('a', 'knapp', 'Visa på karta');
    return grupp('Senaste position', [nod('div', 'mk-sida', [platsText(l), kartlank(a, l)])], 'hel');
  }
  function punkt(l) { return l.lat.toFixed(5) + ', ' + l.lon.toFixed(5); }
  function platsText(l) {
    return nod('div', 'mk-plats', [
      C.el('div', 'mk-varde', l.adress || punkt(l)),
      C.el('div', 'muted small', sedan(l.t) + ', ' + tid(l.t) + (l.n ? ' · inom ' + (l.n < 1000 ? l.n + ' m' : (l.n / 1000).toFixed(1).replace('.', ',') + ' km') : ''))
    ]);
  }
  function kartlank(a, l) {
    a.href = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(punkt(l).replace(' ', '')); a.target = '_blank'; a.rel = 'noopener noreferrer';
    return a;
  }
  /* Liten karta i Fjärrhjälp (Niklas 2026-12-27). Rutorna kommer från CARTO, samma tjänst som launcherns kontaktkort. CARTO får veta vilka
     kartrutor som visas (cirka 600 meter breda), aldrig själva punkten: den ritas här. Trycket öppnar Google Maps. */
  var KARTA_B = 720, KARTA_H = 200, karta = { nyckel: '', el: null };
  function ritaKarta(l) {
    var ljus = getComputedStyle(document.documentElement).colorScheme === 'light', nyckel = [l.lat, l.lon, l.n, ljus].join();
    if (karta.nyckel === nyckel) return kartlank(karta.el, l);   // samma bilder vid varje omritning, annars blinkar kartan
    var meter = 156543 * Math.cos(l.lat * Math.PI / 180), z = 15;
    while (z > 9 && (l.n || 0) / (meter / Math.pow(2, z)) > KARTA_H * .45) z--;   // hela osäkerheten ska synas
    var antal = Math.pow(2, z), lat = l.lat * Math.PI / 180;
    var x = (l.lon + 180) / 360 * antal * 256, y = (1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2 * antal * 256;
    var mitt = C.el('span', 'mk-kartmitt'), radie = (l.n || 0) / (meter / antal);
    for (var ty = Math.floor((y - KARTA_H / 2) / 256); ty * 256 < y + KARTA_H / 2; ty++) for (var tx = Math.floor((x - KARTA_B / 2) / 256); tx * 256 < x + KARTA_B / 2; tx++) {
      var i = C.el('img'); i.alt = ''; i.draggable = false;
      i.style.left = Math.round(tx * 256 - x) + 'px'; i.style.top = Math.round(ty * 256 - y) + 'px';
      i.addEventListener('error', function () { this.remove(); });
      i.src = 'https://basemaps.cartocdn.com/' + (ljus ? 'rastertiles/voyager' : 'dark_all') + '/' + z + '/' + (tx + antal) % antal + '/' + ty + (devicePixelRatio > 1 ? '@2x' : '') + '.png';
      mitt.appendChild(i);
    }
    if (radie > 8) { var ring = C.el('span', 'mk-kartring'); ring.style.width = ring.style.height = Math.round(radie * 2) + 'px'; mitt.appendChild(ring); }
    mitt.appendChild(C.el('span', 'mk-kartpunkt'));
    karta = { nyckel: nyckel, el: nod('a', 'mk-karta', mitt) };
    karta.el.setAttribute('aria-label', 'Öppna positionen i Google Maps');
    return kartlank(karta.el, l);
  }
  /* Trådlös felsökning, så att enheten kan uppdateras från datorn utan kabel. Launchern stänger av den efter den valda tiden. */
  function felsokGrupp(p) {
    var f = p.felsok, text, k = null, vantar = false;
    if (f === undefined) text = 'Publicera backend först, i kortet Bygge och backend.';
    else if (!f && p.sekundar) {
      var vad = arPlatta(p) ? 'plattan' : 'telefonen';
      text = 'Det här är ett sekundärt konto. Byt till ägarens konto på ' + vad + ' och slå på felsökningen på raden för det kontot.';
    } else if (!f) text = 'Inte förberedd. Enheten behöver bygge 278 eller nyare och en behörighet som ges från datorn en gång.';
    else if (f.vantar) {
      vantar = true;
      text = 'Väntar på enheten. Den frågar när hemskärmen visas, annars ' + (vacker(p) ? 'inom några minuter. Sover den och har stängt av wifi dröjer det tills någon tänder skärmen.' : 'ungefär var 15:e minut.');
      k = knapp('Avbryt', null, function () { gor({ gor: 'felsok', device: p.id, hjalp: hjalpId(p), pa: false }, 'Avbrutet.'); });
    } else if (f.till) {
      var kl = new Date(f.till).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
      text = f.stoppas ? 'Stängs av när enheten hör av sig, senast ' + kl + '.' : f.pa ? 'På. Stängs av ' + kl + '.' : 'Väntar på svar på enheten. Tryck Tillåt i rutan på skärmen och kolla att den har wifi. Raden uppdateras när enheten hör av sig nästa gång.';
      vantar = !f.stoppas && !f.pa;
      // Kan ha stängts av för hand på enheten utan att hubben vet om det, så det går alltid att slå på igen.
      k = nod('div', 'adm-knappar', paKnappar(p, 'Slå på igen i ').concat([
        f.stoppas ? null : knapp('Stäng av', null, function () { gor({ gor: 'felsok', device: p.id, hjalp: hjalpId(p), pa: false }, 'Stängs av när enheten hör av sig, senast ' + kl + '.'); })
      ]).filter(Boolean));
    } else {
      text = 'Av. Stängs av igen när tiden är ute. Bara datorer som är godkända på enheten kan ansluta.';
      k = nod('div', 'adm-knappar', paKnappar(p, 'Slå på i '));
    }
    return grupp('Trådlös felsökning', [nod('div', 'mk-sida', [C.el('span', vantar ? 'mk-vantar small' : 'muted small', text), k]), provRad(p)], 'hel');
  }
  /* Prov av ringarna (Niklas 2026-12-27): Fjärrhjälp slår på ADB i 30 sekunder och stänger själv. Orange ring, röd de sista tio, här och på enheten. */
  function provRad(p) {
    var e = hjalpEnhet(p), v = e && e !== 'flera' && e.status === 'godkand' && !e.av ? (e.lage && e.lage.appar || {})['se.grutek.hjalp'] || 0 : 0;
    if (!v) return null;
    if (v < 18) return nod('div', 'mk-sida', C.el('span', 'muted small', 'Prov av ringarna kräver Fjärrhjälp 1.18.'));
    var mitt = PROV && PROV.id === e.id ? PROV : null, r = ring(p), k = knapp('Prova i 30 sekunder', null, function () { prova(e); });
    k.disabled = k.disabled || !!PROV && !PROV.slut || !!r && !(mitt && mitt.slut);
    return nod('div', 'mk-sida mk-prov', [C.el('span', (mitt && mitt.klass || 'muted') + ' small', mitt ? mitt.text : 'Prov av ringarna: orange när ADB är på, röd de sista tio sekunderna. Tänder skärmen.'), k]);
  }
  function prova(e) {
    var start = Date.now(), mitt = PROV = { id: e.id, text: 'Skickar…', klass: 'mk-vantar', slut: false };
    ritaEnheter();
    function klart(text, klass) { mitt.text = text; mitt.klass = klass; mitt.slut = true; }
    function las(s) {
      var nu = (s.enheter || []).filter(function (x) { return x.id === e.id; })[0], svar = String(nu && nu.lage && nu.lage.prov || ''), i = svar.indexOf(':');
      var lage = Number(svar.slice(0, i)) === mitt.nr ? svar.slice(i + 1) : '';
      if (lage === 'pa') { mitt.text = nu.lage.styr ? 'ADB på, röd ring. Stängs av strax.' : nu.lage.adb ? 'ADB på, orange ring.' : 'ADB slås på…'; mitt.klass = 'mk-vantar'; }
      else if (lage === 'klar') klart('Provet gick bra: ADB slogs på och stängdes av igen.', 'good');
      else if (lage) klart('Provet gick inte: ' + lage + '.', 'bad');
      else if (Date.now() - start > 600000) klart('Enheten svarade inte. Tänd skärmen på den och prova igen.', 'bad');
      else mitt.text = 'Väntar på enheten. Med släckt skärm kan det ta några minuter, tänd den så går det fort.';
      if (s.enheter) { HJ = s.enheter; HJT = 0; } byggen();
      if (synlig && !skriver() && !upptagen) ritaEnheter();
      if (!mitt.slut && synlig) setTimeout(function () { C.api('hjalpAgare', { gor: 'las' }).then(las, function () { las({ enheter: HJ }); }); }, 2500);
      else if (!mitt.slut) klart('Avbrutet här. Enheten avslutar provet själv.', 'muted');
    }
    C.api('hjalpAgare', { gor: 'prova', id: e.id }).then(function (s) { mitt.nr = s.prov; las(s); })
      .catch(function (x) { klart(/Okänd åtgärd/.test(x.message) ? 'Hubben uppdaterar sig själv just nu. Prova igen om några minuter.' : x.message, 'bad'); ritaEnheter(); });
  }
  /* Fjärrhjälp är en egen app med eget id. Den hör till enheten med samma modell. Finns två av samma modell gissas inget. */
  function hjalpEnhet(p, lista) {
    lista = lista || HJ;
    if (!lista) return null;
    var m = String(p.model || '').trim().toLowerCase(), lika = m ? lista.filter(function (e) { return e.modell.trim().toLowerCase() === m; }) : [];
    var vara = lika.filter(function (e) { return e.status === 'godkand' && e.grupp !== 'ronny'; });
    if (vara.length) lika = vara;
    return lika.length > 1 ? 'flera' : lika[0] || null;
  }
  /* Versionerna av våra appar på enheten. Hubben glömmer läget efter sex timmars tystnad men minns de senast kända versionerna (kand). */
  function harAppar(e) { return e && e !== 'flera' && (e.lage ? e.lage.appar : e.kand) || {}; }
  /* Ur sparade uppgifter räknas det från när de hämtades, annars står det Svarar inte tills svaret kommit. */
  function tyst(e) { return !e.lage || (HJT || Date.now()) - e.lage.tid > 3600000; }
  /* [text, klass] */
  function hjalpLage(e) {
    if (e.status !== 'godkand') return ['Väntar på att godkännas', 'warn'];
    if (e.av) return ['Av', 'muted'];
    if (tyst(e)) return ['Svarar inte', 'warn'];
    return window.HubHjalp.brist(e) ? ['Behöver ses över', 'warn'] : ['På', 'good'];
  }
  /* Installera direkt genom Fjärrhjälp (Niklas 2026-12-26). Knappen öppnar fliken Fjärrhjälp på rätt enhet, där uppdraget signeras. */
  function installera(p, n) {
    var e = hjalpEnhet(p), har = e && e.lage && e.lage.appar || {}, nyHjalp = HJVER && har['se.grutek.hjalp'] && HJVER.kod > har['se.grutek.hjalp'];
    var nyLauncher = n.mal && !(har['se.grutek.launcher'] >= n.mal);   // nyss installerad härifrån: launchern har bara inte hört av sig än
    if (!HJ || !nyLauncher && !nyHjalp) return null;
    if (p.sekundar) return C.el('p', 'muted small', 'Appen är densamma som på ägarens konto och installeras därifrån.');
    var hinder = !e ? 'Fjärrhjälp finns inte på enheten' : e === 'flera' ? 'flera enheter av samma modell har Fjärrhjälp' : e.status !== 'godkand' ? 'Fjärrhjälp väntar på att godkännas' : e.av ? 'Fjärrhjälp är av på enheten' : e.grupp === 'ronny' ? 'enheten ligger under Ronny i Fjärrhjälp' : '';
    if (hinder) return C.el('p', 'muted small', 'Går inte att installera härifrån: ' + hinder + '.');
    return nod('div', 'adm-knappar mk-installera', [
      nyLauncher ? knapp('Installera b' + n.mal + '…', 'prim', function () { window.HubHjalp.visa(e, 'gk'); }) : null,
      nyHjalp ? knapp('Installera Fjärrhjälp 1.' + HJVER.kod + '…', null, function () { window.HubHjalp.visa(e, 'jag'); }) : null
    ]);
  }
  /* Fjärrhjälps version på raden, som Bygge (Niklas 2026-12-27) */
  function hjalpFakta(p) { return hjalpVersion(hjalpEnhet(p)); }
  function hjalpVersion(e) {
    var v = harAppar(e)['se.grutek.hjalp'], osaker = v && tyst(e);   // senast kända versionen i svart när enheten inte svarar (Niklas 2026-12-29)
    return fakta('Fjärrhjälp', osaker ? C.el('span', 'mk-osaker', '1.' + v) : v ? '1.' + v : '–', !v ? null : HJVER && HJVER.kod > v ? C.el('span', 'warn small', '1.' + HJVER.kod + ' väntar') : osaker ? C.el('span', 'muted small', 'senast känd') : HJVER ? C.el('span', 'good small', 'senaste') : null);
  }
  /* Telefonappen Samtal på raden, som Fjärrhjälp (Niklas 2027-01-01). Bara där den går att välja, alltså aldrig på plattor. Versionen vet Fjärrhjälp. */
  function samtalFakta(p, e) {
    if (!p || p.sekundar || p.franko || p.telefon === undefined || !SAMTAL.kan(p)) return null;
    var appar = harAppar(e), v = Number(appar[SAMTAL.paket]) || 0, kant = !!appar['se.grutek.hjalp'], osaker = v && tyst(e), sen = TELVER && TELVER.kod;
    return fakta('Samtal', osaker ? C.el('span', 'mk-osaker', '1.' + v) : v ? '1.' + v : '–',
      sen && p.telefon && sen > v ? C.el('span', 'warn small', '1.' + sen + ' väntar')
      : !v ? kant ? C.el('span', 'muted small', 'inte installerad') : null
      : osaker ? C.el('span', 'muted small', 'senast känd')
      : !sen ? null : sen > v ? C.el('span', 'muted small', '1.' + sen + ' finns') : C.el('span', 'good small', 'senaste'));
  }
  function hjalpRad(p) {
    var e = hjalpEnhet(p);
    if (!e || e === 'flera') return null;
    var l = hjalpLage(e);
    return C.el('span', l[1] + ' small', 'Fjärrhjälp: ' + l[0].toLowerCase());
  }
  /* Ringen runt enhetens ruta: röd när någon styr den, orange när ADB är på. Launchern och Fjärrhjälp vet var för sig om ADB är på. */
  function ring(p, lista) {
    var e = hjalpEnhet(p, lista), r = e && e !== 'flera' ? window.HubHjalp.ring(e) : null;
    return r || (/^(pa|stoppas)$/.test(felsokLage(p)) ? ['adb', 'ADB är på'] : null);
  }
  function hjalpGrupp(p) {
    var e = hjalpEnhet(p), rubrik = 'Fjärrhjälp';
    function text(t) { return grupp(rubrik, [C.el('p', 'muted small', t)], 'hel'); }
    if (!HJ) return text('Hämtar läget…');
    if (!e) return text('Inte installerad. Installeras från datorn en gång.');
    if (e === 'flera') return text('Flera enheter av samma modell har Fjärrhjälp. Se fliken Fjärrhjälp.');
    var l = hjalpLage(e), v = harAppar(e)['se.grutek.hjalp'], ok = e.status === 'godkand';
    var info = [v ? 'version 1.' + v : '', e.sedd ? 'hördes av ' + sedan(new Date(e.sedd).toISOString()) : '', ok && e.grupp === 'ronny' ? 'ligger under Ronny' : '', p.sekundar ? 'gäller hela enheten, alla konton' : ''].filter(Boolean).join(' · ');
    var brist = ok && !e.av ? window.HubHjalp.brist(e) : '';
    return grupp(rubrik, [nod('div', 'mk-sida', [
      nod('div', 'mk-plats', [C.el('div', 'mk-varde' + (l[1] === 'muted' ? '' : ' ' + l[1]), l[0]), C.el('div', 'muted small', info), brist ? C.el('div', 'warn small', brist) : null,
        e.av ? C.el('div', 'muted small', 'Enheten får inga uppdrag. När du slår på kan det dröja en kvart innan den svarar.') : null]),
      nod('div', 'adm-knappar', [
        knapp(ok ? 'Öppna Fjärrhjälp' : 'Godkänn i Fjärrhjälp', ok ? null : 'prim', function () { window.HubHjalp.visa(e); }),
        ok ? knapp(e.av ? 'Slå på' : 'Stäng av', null, function () { hjalpAv(e, !e.av, p.name); }) : null
      ])
    ])], 'hel');
  }
  function hjalpAv(e, av, namnet) {
    if (upptagen) return;
    upptagen = true; fel(''); not('Sparar…'); rita();
    C.api('hjalpAgare', { gor: 'av', id: e.id, av: av }).then(function (s) { HJ = s.enheter; HJT = 0; not('Fjärrhjälp är ' + (av ? 'avstängd' : 'påslagen') + ' för ' + namnet + '.'); })
      .catch(function (x) { not(''); fel(x.message); }).then(function () { upptagen = false; rita(); });
  }
  function hamtaHjalp() {
    return C.api('hjalpAgare', { gor: 'las' }).then(function (s) { taHjalp(s.enheter); return true; }).catch(function () { return false; });
  }
  function taHjalp(enheter) {
    if (upptagen || !synlig) return;
    var fore = JSON.stringify(HJ), sparadHj = HJT; HJ = enheter || []; HJT = 0;
    byggen();
    if (sparadHj || JSON.stringify(HJ) !== fore) spara();
    if (D && !skriver() && !fraga && (sparadHj || JSON.stringify(HJ) !== fore)) { ritaEnheter(); ritaAppen(); }
  }
  function paKnappar(p, fore) {
    return adbTider(p).map(function (t) { return knapp(fore + t[1], null, function () { gor({ gor: 'felsok', device: p.id, hjalp: hjalpId(p), pa: true, min: t[0] }, begard(p)); }); });
  }
  /* Knappen på raden, till höger om Kopia: en lista med tiderna, och Stäng av när den är på (Niklas 2026-12-26). */
  /* Fjärrhjälp på samma enhet väcker launchern, som sällan får fråga hubben när skärmen är släckt. */
  function hjalpId(p) { var e = hjalpEnhet(p); return e && e !== 'flera' && !e.av ? e.id : undefined; }
  function vacker(p) { var e = hjalpId(p) && hjalpEnhet(p); return !!e && ((e.lage && e.lage.appar || {})['se.grutek.hjalp'] || 0) >= 12; }
  function felsokLage(p) {
    var f = p.felsok;
    if (!f) return '';
    if (f.vantar) return 'vantar';
    if (!(f.till > Date.now())) return 'av';
    return f.stoppas ? 'stoppas' : f.pa ? 'pa' : 'vantar';
  }
  function adbKnapp(p) {
    var lage = felsokLage(p);
    if (!lage) return null;
    // Fjärrhjälp ser att ADB är på fast launchern inte slog på den: då finns ingen sluttid, men den ska gå att stänga av.
    var annan = lage === 'av' && (ring(p) || [])[0] === 'adb', pa = lage === 'pa' || annan, text = annan ? 'utan tid' : { av: 'Av', vantar: 'Väntar', stoppas: 'Stängs av' }[lage] || 'till ' + new Date(p.felsok.till).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
    // Listan är webbläsarens egen och ligger genomskinlig över knappen: den klipps inte av kortet och går att styra med tangentbord och finger.
    var s = C.el('select');
    var val = [['', 'ADB: ' + text]].concat(adbTider(p).map(function (t) { return [String(t[0]), (annan ? 'Stäng av om ' : pa ? 'Ny tid: ' : 'På i ') + t[1]]; }), pa ? [['av', 'Stäng av']] : lage === 'vantar' ? [['av', 'Avbryt']] : []);
    val.forEach(function (v, i) { var o = C.el('option', null, v[1]); o.value = v[0]; if (!i) o.disabled = o.selected = true; s.appendChild(o); });
    s.disabled = last(); s.title = 'Trådlös felsökning';
    s.setAttribute('aria-label', 'Trådlös felsökning på ' + p.name);
    s.addEventListener('change', function () {
      var av = s.value === 'av';
      gor({ gor: 'felsok', device: p.id, hjalp: hjalpId(p), pa: !av, min: av ? undefined : Number(s.value) }, !av ? begard(p) : pa ? 'Stängs av när ' + p.name + ' hör av sig.' : 'Avbrutet.');
    });
    return nod('div', 'mk-adb ' + (annan ? 'pa' : lage), [C.el('span', 'mk-rubrik', pa ? 'ADB på' : 'ADB'), C.el('span', 'mk-adb-lage', text), s]);
  }
  /* Stabil eller Beta bredvid ADB (Niklas 2026-12-31), samma val som Standardversion i popupen. Medan Beta på alla löper gäller valet efteråt.
     På ett delat konto bestämmer ägarens konto, så där finns ingen lista. */
  function kanalKnapp(p) {
    if (p.sekundar || p.franko) return null;
    var nu = (p.standard || p.channel) === 'stabil' ? 'stabil' : 'beta';
    var s = valj([['stabil', 'Stabil, bara godkända byggen'], ['beta', 'Beta, varje nytt bygge']], nu, function (v) {
      gor({ gor: 'enhet', device: p.id, channel: v }, D.betaTill ? 'Sparat. Gäller när Beta-tiden är slut.' : p.name + ' får ' + (v === 'stabil' ? 'bara stabila byggen. Är bygget på enheten nyare ligger det kvar tills stabil kommer ikapp.' : 'varje nytt bygge, när skärmen är släckt.'));
    }, 'Stabil eller Beta på ' + p.name);
    s.title = 'Stabil eller Beta';
    return nod('div', 'mk-adb', [C.el('span', 'mk-rubrik', D.betaTill ? 'Efter ' + C.hhmm(D.betaTill) : 'Version'), C.el('span', 'mk-adb-lage', nu === 'stabil' ? 'Stabil' : 'Beta'), s]);
  }
  /* Äldre byggen kan bara 30 minuter. */
  function adbTider(p) { return [[30, '30 minuter'], [120, '2 timmar'], [480, '8 timmar']].slice(0, p.versionCode >= 295 ? 3 : 1); }
  /* Installera nu på raden (Niklas 2026-12-31): Fjärrhjälp lägger in enhetens nästa bygge direkt, även med skärmen tänd. Knappen finns bara när ett
     bygge väntar. e.inst = trycket i hubben: { k: bygge, t: när, ut: när enheten fick det }. Försvinner efter en kvart. */
  var HJALP_TVINGA = 16;
  function tvingaRad(p, n) {
    var e = hjalpEnhet(p), appar = harAppar(e);
    if (!n.mal || p.sekundar || p.franko || !e || e === 'flera' || e.status !== 'godkand' || e.av || e.grupp === 'ronny' || !(appar['se.grutek.hjalp'] >= HJALP_TVINGA)) return null;
    var i = e.inst && e.inst.k === n.mal ? e.inst : null, utan = e.lage && e.lage.wifi === false, sen = i && i.ut && Date.now() - i.ut > 300000, text = '', cls = 'muted';
    if (i && !i.ut) text = utan ? 'b' + n.mal + ' väntar på att enheten får wifi' : 'b' + n.mal + ' läggs in när enheten svarar, oftast inom 3 min';
    else if (i && !sen) text = 'b' + n.mal + ' installeras …';
    else if (i) { text = 'Enheten har inte svarat att b' + n.mal + ' är inne'; cls = 'warn'; }
    else if (utan) text = 'Enheten har inget wifi just nu';
    return nod('div', 'mk-tvinga', [
      text ? C.el('span', cls + ' small', text) : null,
      i && !sen ? null : knapp(i ? 'Försök igen' : 'Installera b' + n.mal + ' nu', null, function () {
        bekrafta(this, 'Ja, installera b' + n.mal + ' nu', 'Även om ' + p.name + ' används. Launchern startas om.', function () {
          gor({ gor: 'tvinga', device: p.id }, 'Skickat till ' + p.name + '. Bygget läggs in när enheten svarar, oftast inom tre minuter.');
        });
      })
    ]);
  }
  /* Prioriterad Beta (Niklas 2027-01-01): nya versioner läggs in direkt, även med skärmen tänd, medan enheten står på Beta och ADB är på. */
  function prioRad(p) {
    var e = hjalpEnhet(p);
    if (p.prio === undefined || p.sekundar || p.franko || !e || e === 'flera' || e.status !== 'godkand' || e.av || e.grupp !== 'vara') return null;
    var l = e.lage, text = !p.prio ? '' : p.channel === 'stabil' ? 'Verkar bara på Beta' : !(l && l.adb && !tyst(e)) ? 'Verkar när ADB är på' : l.wifi === false ? 'Väntar på wifi' : 'Läggs in direkt';
    var c = C.el('input'); c.type = 'checkbox'; c.checked = p.prio; c.disabled = last();
    c.setAttribute('aria-label', 'Prioriterad Beta på ' + p.name);
    c.addEventListener('change', function () { gor({ gor: 'prio', device: p.id, pa: c.checked }, c.checked ? 'Sparat. Medan ADB är på läggs nya versioner in direkt på ' + p.name + ', även om appen är öppen.' : 'Sparat. Nya versioner väntar på släckt skärm.'); });
    return nod('div', 'mk-prio', nod('label', null, [c, nod('span', null, [C.el('span', null, 'Prioriterad Beta'), text ? C.el('span', (/direkt$/.test(text) ? 'good' : 'muted') + ' small', text) : null])]));
  }
  function begard(p) { return 'Begärd för ' + p.name + '. ' + (vacker(p) ? 'Det tar några minuter. Tänd skärmen på enheten om det ska gå fort.' : 'Gå till hemskärmen på enheten om det ska gå fort.'); }
  /* Koppla från frågar på plats, och svaret ligger inte där knappen låg, så att ett dubbeltryck inte räcker. */
  function franGrupp(p) {
    if (!p.egen) return null;
    var text = p.franko ? 'Ta bort ur listan' : 'Koppla från', info = p.franko
      ? 'Enheten kan inte hämta något mer, men det som redan finns på den raderas först när launchern öppnas.'
      : 'Allt från hubben raderas på enheten och den blir en ren launcher.';
    if (fraga !== p.id) return grupp(text, [nod('div', 'mk-sida', [C.el('span', 'muted small', info), knapp(text + '…', 'fara', function () { fraga = p.id; ritaEnheter(); })])], 'hel');
    return grupp(text, [
      C.el('p', null, text + ' ' + p.name + '? ' + info),
      nod('div', 'mk-sida', [
        knapp('Ja, ' + text.toLowerCase(), 'fara', function () {
          fraga = ''; gor({ gor: 'kopplaFran', device: p.id }, p.franko ? 'Borttagen.' : 'Hubben skickar inget mer. Det hämtade raderas när enheten synkar nästa gång.');
        }),
        knapp('Avbryt', null, function () { fraga = ''; ritaEnheter(); })
      ])
    ], 'hel');
  }
  function grupp(rubrik, barn, cls) { return nod('section', 'mk-del' + (cls ? ' ' + cls : ''), [C.el('h3', 'adm-grupp', rubrik)].concat(barn)); }
  function falt(etikett, ctl, info) { return nod('div', 'mk-falt', [C.el('div', 'mk-etikett', etikett)].concat(ctl, info ? C.el('div', 'muted small', info) : null)); }

  /* ---------- Nya enheter ---------- */
  /* Guiden för byte till ny telefon (bytmobil.js) använder samma knappar, listor och frågor. */
  function oppnaByt() {
    window.HubByt.oppna({ C: C, D: function () { return D; }, NYA: function () { return NYA.filter(function (n) { return n.typ !== 'ronny'; }); }, HJ: function () { return HJ; }, nod: nod, knapp: knapp, valj: valj, bekrafta: bekrafta, gor: gor, bock: bock,
      hjalpEnhet: hjalpEnhet, hamtaHjalp: hamtaHjalp, taHjalp: taHjalp, tid: tid, sedan: sedan, modell: modell, delarna: delarna, visaKopia: visaKopia, lasOm: function () { window.HubMobil.lasOm(); } });
  }
  function ritaNya() {
    C.fill('mk-byt', D && D.phones.length ? [nod('div', 'mk-sida', [C.el('span', 'muted small', 'Ska någon byta telefon? Guiden tar med launchern, hemskärmarna och apparna.'), knapp('Byt till ny telefon', null, oppnaByt)])] : []);
    if (!NYA.length && sparad()) { C.fill('mk-nya', [C.el('p', 'muted small', 'Kontrollerar om någon ny enhet väntar …')]); return; }
    if (!NYA.length) {
      C.fill('mk-nya', [C.el('p', 'muted small', 'Ingen ny enhet väntar. Installera GK Launcher på en telefon eller platta och öppna den, så syns den här av sig själv inom en minut. Den är en ren launcher tills du väljer vad den ska få.')]);
      return;
    }
    C.fill('mk-nya', NYA.map(function (n) {
      if (n.typ === 'ronny') return ritaRonny(n);
      var inp = C.el('input'); inp.type = 'text'; inp.maxLength = 60; inp.placeholder = 'Vems är den? (namn)'; inp.setAttribute('aria-label', 'Namn på enheten');
      inp.id = 'mk-namn-' + n.ref;
      var nyckel = 'ny:' + n.ref;
      inp.value = namnPa[nyckel] || ''; inp.addEventListener('input', function () { namnPa[nyckel] = inp.value; });
      var ok = n.status === 'godkand', forGammal = !(n.bygge >= HUBB_APP);
      if (!utkast[nyckel]) utkast[nyckel] = [];
      // Frågan kommer på plats, där knappen låg. Högst upp på sidan missades den, och då godkändes inget.
      if (fraga === nyckel && !ok) return nod('div', 'mk-ny', [
        nod('div', null, [C.el('div', 'mk-kod', n.kod), C.el('div', null, 'Står samma kod på enheten, under Inställningar, System, Synk?'),
          C.el('div', 'muted small', (inp.value ? inp.value + ' får: ' : 'Enheten får: ') + delText(utkast[nyckel]) + '.')]),
        nod('div', 'adm-knappar', [
          knapp('Ja, synka enheten', 'prim', function () {
            fraga = ''; gor({ gor: 'godkann', ref: n.ref, name: namnPa[nyckel] || '', delar: utkast[nyckel] }, 'Godkänd. Enheten kopplas inom en minut när launchern är öppen.');
          }),
          knapp('Avbryt', null, function () { fraga = ''; ritaNya(); })
        ])
      ]);
      return nod('div', 'mk-ny', [
        nod('div', null, [C.el('div', 'mk-kod', n.kod), C.el('div', 'muted small', modell({ model: n.modell }) + (n.platta ? ' · platta' : ' · telefon') + ' · sågs ' + sedan(n.sedd))]),
        ok || forGammal ? null : nod('div', 'mk-synk', [C.el('div', null, 'Välj vad som ska synkas'), kryss(nyckel, n.modell)]),
        nod('div', 'adm-knappar', ok ? [C.el('span', 'muted', 'Godkänd. Enheten hämtar det du valt när launchern är öppen.')] : [
          forGammal ? C.el('span', 'muted small', 'Behöver bygge ' + HUBB_APP + ' eller nyare') : inp,
          forGammal ? null : knapp('Synka enheten', 'prim', function () {
            fraga = nyckel; ritaNya();
          }),
          knapp('Neka', 'fara', function () { gor({ gor: 'neka', ref: n.ref }, 'Nekad.'); })
        ])
      ]);
    }));
  }

  /* Ronnys platta (Niklas 2026-12-27): Ronnys Hub visar en kod. Godkänd hämtar plattan Ronnys sida själv, så här finns inget att välja. */
  function ritaRonny(n) {
    var ok = n.status === 'godkand', nyckel = 'ny:' + n.ref;
    var vem = C.el('div', 'muted small', 'Ronnys Hub · ' + modell({ model: n.modell }) + ' · sågs ' + sedan(n.sedd));
    if (fraga === nyckel && !ok) return nod('div', 'mk-ny', [
      nod('div', null, [C.el('div', 'mk-kod', n.kod), C.el('div', null, 'Står samma kod på plattan?'), C.el('div', 'muted small', 'Den som har plattan kommer in på Ronnys sida.')]),
      nod('div', 'adm-knappar', [
        knapp('Ja, koppla plattan', 'prim', function () { fraga = ''; gor({ gor: 'godkann', ref: n.ref }, 'Godkänd. Plattan öppnar Ronnys sida inom en minut.'); }),
        knapp('Avbryt', null, function () { fraga = ''; ritaNya(); })
      ])
    ]);
    return nod('div', 'mk-ny', [
      nod('div', null, [C.el('div', 'mk-kod', n.kod), vem]),
      nod('div', 'adm-knappar', ok ? [C.el('span', 'muted', 'Godkänd i en timme. Plattan hämtar Ronnys sida när koden visas på den.')] : [
        knapp('Koppla plattan', 'prim', function () { fraga = nyckel; ritaNya(); }),
        knapp('Neka', 'fara', function () { gor({ gor: 'neka', ref: n.ref }, 'Nekad.'); })
      ])
    ]);
  }

  /* ---------- Vad enheten får härnäst ---------- */
  function nasta(p, d) {
    d = d || D;
    var stabil = p.channel === 'stabil', regel = p.update || d.policy, senaste = d.versions[0] && d.versions[0].versionCode;
    var mal = stabil ? d.stable : senaste, tak = regel.maxVersionCode;
    if (!p.versionCode) return { text: 'Har inte rapporterat någon version än' };
    if (!mal) return { text: stabil ? 'Väntar tills ett bygge är godkänt som stabilt' : 'Inget bygge i Drive' };
    if (p.versionCode === mal) return { text: 'Har senaste ' + (stabil ? 'stabila' : 'bygget'), bra: true };
    if (p.versionCode > mal) return { text: 'Har nyare än stabil och ligger kvar tills stabil kommer ikapp' };
    if (tak && mal > tak) return { text: 'Uppdateras inte: låst till högst b' + tak };
    return { text: 'Får ' + version(mal, d) + (regel.force ? ', startar installationen själv' : ', frågar först'), mal: mal };
  }

  function ritaKommande() {
    var b = D.pending || {}, delar = [];
    var huvud = nod('tr', null, ['Enhet', 'Har', 'Får härnäst'].map(function (t) { return C.el('th', null, t); }));
    delar.push(nod('div', 'table-wrap', nod('table', 'mk-tabell', [huvud].concat(D.phones.map(function (p) {
      var n = nasta(p);
      return nod('tr', null, [C.el('td', null, p.name), rull(C.el('td', null, p.versionCode ? 'b' + p.versionCode : '–'), 'kom:' + p.id + ':har'), rull(C.el('td', n.bra ? 'good' : null, n.text), 'kom:' + p.id)]);
    })))));
    var fran = D.phones.reduce(function (m, p) { var n = nasta(p); return n.mal ? Math.min(m, p.versionCode) : m; }, Infinity);
    var klara = D.versions.filter(function (v) { return v.versionCode > fran && v.notes; });
    if (klara.length) {
      delar.push(C.el('h3', 'adm-grupp', 'Byggt men inte på alla enheter'));
      delar.push(nod('ul', 'small mk-lista', klara.map(function (v) { return C.el('li', null, 'b' + v.versionCode + ': ' + v.notes); })));
    }
    delar.push(C.el('h3', 'adm-grupp', b.ahead ? 'Kommer i nästa bygge (' + b.ahead + ' ändringar' + (b.devVersion ? ', version ' + b.devVersion : '') + ')' : 'Nästa bygge'));
    delar.push(b.ahead ? nod('ul', 'small mk-lista', (b.pending || []).map(function (c) { return C.el('li', null, c.msg); }))
      : C.el('p', 'muted small', b.ahead === 0 ? 'Inga ändringar väntar på att byggas.' : 'Kunde inte läsa väntande ändringar från GitHub.'));
    C.fill('mk-kommande', delar); rulla($('mk-kommande'));
  }

  /* ---------- Enheter ---------- */
  function takVal(arv) {
    return (arv ? [['arv', 'Som alla enheter']] : []).concat([['', 'Ingen spärr']], D.versions.map(function (v) { return [v.versionCode, 'Högst b' + v.versionCode]; }));
  }
  /* En rad per enhet. Inställningarna öppnas i en popup (Niklas 2026-12-27) där enhetens namn alltid syns, så att man inte ändrar på fel enhet. */
  /* När enheten senast hördes av: Fjärrhjälp frågar hubben var tredje minut även i vila, launchern mest när den används. */
  function hordes(p) {
    var e = hjalpEnhet(p), l = e && e !== 'flera' && e.status === 'godkand' && e.lage, t = p.seen ? new Date(p.seen).getTime() || 0 : 0;
    return { tid: Math.max(t, l ? l.tid : 0), lage: l && l.tid >= t && l.batteri >= 0 ? l : null, nasta: l && !e.av ? l.tid + (l.nasta || 180) * 1000 : 0 };
  }
  /* Uppdateringsknappen på Enheter (Niklas 2026-12-27). Enheterna går inte att ropa på, de hör av sig själva. Efter trycket följs därför
     varje enhet tills den har svarat eller borde ha gjort det. fore: { enhet: när den hördes av vid trycket }. */
  var avstamning = null;
  function svarat(p) { var h = hordes(p); return h.tid > avstamning.fore[p.id] || avstamning.start - h.tid < 60000; }
  function avstamd(p) {
    var h = hordes(p), nar = 'hördes av ' + (h.tid ? sedan(new Date(h.tid).toISOString()) : 'aldrig');
    if (!avstamning || avstamning.fore[p.id] === undefined) return C.el('span', 'muted small', nar);
    if (svarat(p)) return C.el('span', 'good small', 'har svarat, ' + nar);
    if (!h.nasta) return C.el('span', 'muted small', nar + ', hör av sig när den används');
    var kvar = Math.ceil((h.nasta - Date.now()) / 60000);
    return kvar > -1 ? C.el('span', 'small', nar + ', svarar ' + (kvar > 1 ? 'inom ' + kvar + ' min' : 'strax')) : C.el('span', 'warn small', nar + ', svarar inte just nu');
  }
  function foljAvstamning() {
    clearTimeout(avstamning.timer);
    if (!synlig) { avstamning = null; return; }
    var vantar = D.phones.some(function (p) { return avstamning.fore[p.id] !== undefined && hordes(p).nasta && !svarat(p); });
    if (!skriver() && !fraga && !upptagen) ritaEnheter();
    // Listan läses om av kollaNya. Efter tolv minuter har även en enhet på mobilnät haft tid att svara.
    if (vantar && Date.now() - avstamning.start < 720000) avstamning.timer = setTimeout(foljAvstamning, 10000);
    else avstamning.timer = setTimeout(function () { avstamning = null; if (synlig && !skriver() && !fraga && !upptagen) ritaEnheter(); }, 60000);
  }
  /* ---------- Ronnys Hub bland enheterna (Niklas 2026-12-28) ---------- */
  /* Ronnys Hub är en egen app och finns inte i launcherns lista. Fjärrhjälp vet vilka enheter som har den, och hubben minns plattor som
     kopplats med kod men saknar Fjärrhjälp. Den får en egen rad även på en platta som redan står här med GK Launcher. */
  function ronnyRader() {
    if (!HJ) return [];
    var RH = 'se.ronnyhub.launcher', version = function (e) { return Number(e.lage ? (e.lage.appar || {})[RH] : e.rh) || 0; };
    var med = HJ.filter(function (e) { return e.status === 'godkand' && (e.grupp === 'ronny' || version(e) > 0); });
    function lika(a, b) { return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase(); }
    if (med.length) window.HubHjalp.hamtaRonny(ronnyHamtad);
    return med.map(function (e) {
      var l = e.lage, har = version(e), mal = window.HubHjalp.ronnyMal(e), r = window.HubHjalp.ring(e), h = hjalpLage(e), senast = l ? l.tid : e.sedd;
      var beta = e.grupp !== 'ronny' || e.kanal === 'beta', egen = e.grupp === 'ronny', namnet = egen ? e.namn || 'Ronnys platta' : 'Ronnys Hub', m = modell({ model: e.modell });
      var b = nod('button', 'mk-grupp mk-telefon', [
        bild({ model: e.modell, name: namnet }),
        nod('span', 'mk-vem', [nod('span', 'mk-namn', [C.el('strong', null, namnet), C.el('span', 'mk-beta' + (beta ? '' : ' mk-stabil'), beta ? 'Beta' : 'Stabil')]),
          C.el('span', 'muted small', egen ? 'Ronnys Hub · ' + m : 'på ' + (e.namn || m)),
          C.el('span', 'muted small', 'hördes av ' + (senast ? sedan(new Date(senast).toISOString()) : 'aldrig')), C.el('span', h[1] + ' small', 'Fjärrhjälp: ' + h[0].toLowerCase()),
          r ? C.el('span', 'small mk-ringtext ' + r[0], r[1]) : null]),
        nod('span', 'mk-data', [
          fakta('Batteri', batteri({ battery: l && l.batteri >= 0 ? l.batteri : null }), l && l.laddar ? C.el('span', 'good small', 'laddar') : null),
          fakta('Version', har ? '1.0.' + har : '–', !har || !mal ? null : mal.kod > har ? C.el('span', 'warn small', '1.0.' + mal.kod + ' väntar') : C.el('span', 'good small', 'senaste')),
          hjalpVersion(e),
          fakta('Android', String(l && l.android || '–').replace(/\s*\(.*/, '')),
          fakta('Kopia', '–')
        ])
      ]);
      b.type = 'button'; b.title = 'Öppna i Fjärrhjälp';
      b.addEventListener('click', function () { window.HubHjalp.visa(e); });
      return rullRad(nod('div', 'mk-enhetsrad' + (r ? ' ring-' + r[0] : ''), b), 'r' + e.id);
    }).concat(RONNYHUB.filter(function (k) { return !med.some(function (e) { return lika(e.modell, k.modell); }); }).map(function (k) {
      return nod('div', 'mk-enhetsrad', nod('div', 'mk-grupp mk-telefon mk-utan', [
        bild({ model: k.modell, name: 'platta' }),
        nod('span', 'mk-vem', [nod('span', 'mk-namn', C.el('strong', null, 'Ronnys Hub')), C.el('span', 'muted small', 'på ' + modell({ model: k.modell })),
          C.el('span', 'muted small', 'kopplad ' + tid(k.t)), C.el('span', 'muted small', 'Batteri och version visas när Fjärrhjälp finns på plattan.')]),
        knapp('Ta bort ur listan', null, function () { gor({ gor: 'ronnyBort', modell: k.modell }, 'Borttagen ur listan. Plattan har kvar Ronnys sida.'); })
      ]));
    }));
  }
  function ronnyHamtad() { ritaSpar(); if (synlig && D && !skriver() && !fraga && !upptagen) ritaEnheter(); }

  /* Beta på alla i fem timmar när flera arbetar ihop, sedan tillbaka till varje enhets standard (Niklas 2026-12-30). Hubben byter
     tillbaka själv (backend/Kanal.js). Ronnys platta har sitt eget val i Fjärrhjälp. */
  function allaRad() {
    if (D.betaTill === undefined || !D.phones.length) return null;   // backend är inte uppdaterad än
    var till = D.betaTill, kl = till ? C.hhmm(till) : '';
    var s = valj([['std', 'Standard']].concat(till ? [['beta', 'Beta till ' + kl], ['mer', 'Beta, 5 timmar från nu']] : [['beta', 'Beta i 5 timmar']]), till ? 'beta' : 'std', function (v) {
      gor({ gor: 'betaTid', pa: v !== 'std' }, v === 'std' ? 'Sparat. Enheterna har sin standard igen.' : 'Sparat. Alla enheter får Beta i 5 timmar.');
    }, 'Version att få för alla enheter');
    var info = !till ? 'Beta på alla när ni arbetar ihop. Efter 5 timmar får varje enhet sin standard igen.' : till < Date.now() ? 'Tiden är slut. Enheterna får sin standard inom några minuter.' : 'Alla får Beta till ' + kl + '. Sedan får varje enhet sin standard igen.';
    return nod('div', 'mk-sida mk-alla', [nod('span', null, ['Alla enheter', C.el('span', 'muted small mk-info', info)]), s]);
  }
  function ritaEnheter() {
    ritaRuta();
    var ronny = ronnyRader();
    if (!D.phones.length && !ronny.length) { C.fill('mk-enheter', [C.el('p', 'muted small', 'Ingen enhet har synkat än.')]); return; }
    var delar = [allaRad()].filter(Boolean);
    D.phones.forEach(function (p) {
      var n = nasta(p), r = ring(p), l = hordes(p).lage;   // batteriet från den som hördes av sist
      var kopia = D.backups.filter(function (x) { return x.deviceId === p.id; })[0];
      var samtal = samtalFakta(p, hjalpEnhet(p));
      var b = nod('button', 'mk-grupp mk-telefon', [
        bild(p),
        nod('span', 'mk-vem', [nod('span', 'mk-namn', [C.el('strong', null, p.name), p.channel === 'stabil' ? C.el('span', 'mk-beta mk-stabil', 'Stabil') : C.el('span', 'mk-beta', 'Beta')]), modell(p) !== p.name ? C.el('span', 'muted small', modell(p)) : null, D.betaTill && p.standard === 'stabil' && p.channel !== 'stabil' ? C.el('span', 'muted small', 'Stabil igen ' + C.hhmm(D.betaTill)) : null, rull(avstamd(p), p.id + ':hord'), rull(hjalpRad(p), p.id + ':hjalp'), r ? C.el('span', 'small mk-ringtext ' + r[0], r[1]) : null,
          p.franko ? C.el('span', 'bad small', 'kopplas från') : null]),
        nod('span', 'mk-data' + (samtal ? ' mk-sex' : ''), [
          fakta('Batteri', batteri(l ? { battery: l.batteri } : p), (l ? l.laddar : p.charging) ? C.el('span', 'good small', 'laddar') : null),
          fakta('Bygge', p.versionCode ? 'b' + p.versionCode : '–', n.mal ? C.el('span', 'warn small', 'b' + n.mal + ' väntar') : n.bra ? C.el('span', 'good small', 'senaste') : null),
          hjalpFakta(p),
          samtal,
          fakta('Android', String(p.android || '–').replace(/\s*\(.*/, '')),
          fakta('Kopia', kopia ? sedan(kopia.created) : 'ingen')
        ])
      ]);
      b.type = 'button'; b.setAttribute('aria-haspopup', 'dialog');
      b.addEventListener('click', function () { oppnaRuta(p.id); });
      delar.push(rullRad(nod('div', 'mk-enhetsrad' + (r ? ' ring-' + r[0] : ''), [b, nod('div', 'mk-listor', [kanalKnapp(p), adbKnapp(p)]), prioRad(p), tvingaRad(p, n)]), p.id));
    });
    C.fill('mk-enheter', delar.concat(ronny)); rulla($('mk-enheter'));
  }
  function oppnaRuta(id) {
    if (!ruta) {
      var dlg = C.el('dialog', 'rc-dlg mk-dlg'), x = C.el('button', 'kp-stang', '×');
      ruta = { dlg: dlg, vem: C.el('div', 'mk-dlg-vem'), not: C.el('p', 'muted small'), fel: C.el('p', 'error small'), kropp: C.el('div', 'mk-dlg-kropp') };
      x.type = 'button'; x.setAttribute('aria-label', 'Stäng');
      x.addEventListener('click', function () { dlg.close(); });
      ruta.not.setAttribute('role', 'status'); ruta.fel.setAttribute('role', 'alert');
      dlg.append(nod('div', 'mk-dlg-topp', [ruta.vem, x, ruta.not, ruta.fel]), ruta.kropp);
      // Ett tryck utanför stänger (Niklas 2026-12-27), men inte ett drag som börjar inne i popupen och inte när synkval är osparade.
      var utanfor = false;
      dlg.addEventListener('pointerdown', function (e) { utanfor = e.target === dlg; });
      dlg.addEventListener('pointercancel', function () { utanfor = false; });
      dlg.addEventListener('click', function (e) {
        var ut = utanfor && e.detail > 0; utanfor = false;
        if (!ut) return;
        if (utkast[oppenEnhet]) not('Tryck Spara eller Avbryt under synkvalen först.'); else dlg.close();
      });
      // Esc och bakåt: ett namn som håller på att skrivas sparas, som när man lämnar fältet.
      dlg.addEventListener('cancel', function () { if (dlg.contains(document.activeElement)) document.activeElement.blur(); });
      dlg.addEventListener('close', function () {
        var p = enhet(oppenEnhet);
        fraga = ''; delete utkast[oppenEnhet];   // ett val som inte sparats följer inte med till nästa gång
        oppenEnhet = '';
        if (!synlig) return;
        ritaEnheter();
        var g = document.querySelectorAll('#mk-enheter .mk-telefon')[D.phones.indexOf(p)];
        if (g) g.focus({ preventScroll: true });
      });
      document.body.appendChild(dlg);
    }
    fraga = ''; fel(''); not(''); oppenEnhet = id; ritaRuta();
    ruta.dlg.showModal(); ruta.kropp.scrollTop = 0;
  }
  function ritaRuta() {
    if (!ruta || !oppenEnhet) return;
    var p = enhet(oppenEnhet);
    if (!p) { ruta.dlg.close(); return; }   // borttagen ur listan
    var y = ruta.kropp.scrollTop;
    ruta.dlg.setAttribute('aria-label', 'Inställningar för ' + p.name);
    ruta.vem.replaceChildren(bild(p), nod('div', 'mk-vem', [
      nod('span', 'mk-namn', [C.el('strong', null, p.name), C.el('span', 'mk-beta' + (p.channel === 'stabil' ? ' mk-stabil' : ''), p.channel === 'stabil' ? 'Stabil' : 'Beta')]),
      modell(p) !== p.name ? C.el('span', 'muted small', modell(p)) : null]));
    ruta.kropp.replaceChildren(enhetVal(p));
    ruta.kropp.scrollTop = y;
  }
  function enhetVal(p) {
    var kopior = D.backups.filter(function (b) { return b.deviceId === p.id; }), n = nasta(p), gammal = p.versionCode && p.versionCode < NY_APP;
    var inp = C.el('input'); inp.type = 'text'; inp.maxLength = 60; inp.value = p.ownName ? p.name : ''; inp.placeholder = p.model; inp.disabled = last();
    inp.setAttribute('aria-label', 'Namn på ' + p.name);
    inp.addEventListener('change', function () { gor({ gor: 'enhet', device: p.id, name: inp.value }, 'Namnet är sparat.'); });
    var regel = p.update, kanal = (p.standard || p.channel) === 'stabil' ? 'stabil' : 'beta';
    var bestalld = p.backupRequested || p.restoring;
    return nod('div', 'mk-enhet', nod('div', 'mk-delning', [
      grupp('Enhet', [
        falt('Namn', inp),
        falt('Våra egna widgetar', valj([['1', 'Syns'], ['0', 'Dolda']], p.ownWidgets ? '1' : '0', function (v) {
          gor({ gor: 'enhet', device: p.id, ownWidgets: v === '1' }, v === '1' ? 'Widgetarna kommer tillbaka på sina platser vid nästa synk.' : 'Widgetarna döljs vid nästa synk. Platserna sparas.');
        }, 'Våra egna widgetar på ' + p.name), gammal ? 'Kräver bygge ' + NY_APP + ' eller nyare på enheten.' : 'Klocka och väder syns alltid.')
      ]),
      grupp('Uppdateringar', [
        falt(D.betaTill ? 'Standard, gäller efter ' + C.hhmm(D.betaTill) : 'Standardversion', valj([['beta', 'Beta, varje nytt bygge'], ['stabil', 'Stabil, bara godkända']], kanal, function (v) { gor({ gor: 'enhet', device: p.id, channel: v }, D.betaTill ? 'Sparat. Gäller när Beta-tiden är slut.' : 'Sparat. Gäller från nästa synk.'); }, 'Standardversion för ' + p.name), p.sekundar ? 'Appen är gemensam för alla konton på enheten. Ägarens konto bestämmer vad Fjärrhjälp lägger in.' : kanal === 'beta' ? 'Fjärrhjälp lägger in nya byggen själv när skärmen är släckt.' : 'Fjärrhjälp lägger in det stabila bygget på fredagar från kl. 20, när skärmen är släckt.'),
        falt('Spärr', [
          valj(takVal(true), regel ? regel.maxVersionCode || '' : 'arv', function (v) {
            gor({ gor: 'enhet', device: p.id, update: v === 'arv' ? null : { maxVersionCode: v ? Number(v) : null, force: !!(regel && regel.force) } }, 'Sparat. Gäller från nästa synk.');
          }, 'Högsta version för ' + p.name),
          regel ? valj([['0', 'Fråga först'], ['1', 'Starta installationen själv']], regel.force ? '1' : '0', function (v) {
            gor({ gor: 'enhet', device: p.id, update: { maxVersionCode: regel.maxVersionCode, force: v === '1' } }, 'Sparat. Gäller från nästa synk.');
          }, 'Installation på ' + p.name) : null
        ], null),
        C.el('p', 'small' + (n.bra ? ' good' : n.mal ? ' warn' : ' muted'), (p.appVersion ? p.appVersion + ' ' : '') + (p.versionCode ? 'b' + p.versionCode + '. ' : '') + n.text + '.'),
        installera(p, n)
      ]),
      platsGrupp(p),
      felsokGrupp(p),
      hjalpGrupp(p),
      synkGrupp(p),
      grupp('Säkerhetskopia', [nod('div', 'mk-sida', [
        C.el('span', 'mk-varde', kopior.length ? kopior.length + (kopior.length === 1 ? ' kopia' : ' kopior') + ', senaste ' + sedan(kopior[0].created) : 'Ingen kopia än'),
        nod('div', 'adm-knappar', bestalld ? [
          C.el('span', 'muted small', p.restoring ? 'Återställs vid nästa synk' : 'Beställd, tas vid nästa synk'), knapp('Avbryt', null, function () { gor({ gor: 'avbryt', device: p.id }, 'Avbrutet.'); })
        ] : knapp('Ta kopia nu', null, function () { gor({ gor: 'kopia', device: p.id }, 'Beställd. Enheten laddar upp kopian vid nästa synk.'); }))
      ])], 'hel'),
      appGrupp(p, SAVIDDEN),
      appGrupp(p, SAMTAL),
      franGrupp(p)
    ]));
  }

  /* ---------- Versioner ---------- */
  function ritaVersioner() {
    var pol = D.policy, delar = [
      rad('Spärr för alla enheter', [
        valj(takVal(false), pol.maxVersionCode || '', function (v) { gor({ gor: 'policy', update: { maxVersionCode: v ? Number(v) : null, force: pol.force } }, 'Sparat.'); }, 'Högsta version för alla'),
        valj([['0', 'Fråga först'], ['1', 'Starta installationen själv']], pol.force ? '1' : '0', function (v) { gor({ gor: 'policy', update: { maxVersionCode: pol.maxVersionCode, force: v === '1' } }, 'Sparat.'); }, 'Installation på alla')
      ], 'Gäller enheter som står på Som alla enheter.')
    ];
    var pa = {};
    D.phones.forEach(function (p) { if (p.versionCode) (pa[p.versionCode] = pa[p.versionCode] || []).push(p.name); });
    var huvud = nod('tr', null, ['Bygge', 'Datum', 'På enheter', ''].map(function (t) { return C.el('th', null, t); }));
    delar.push(nod('div', 'table-wrap', nod('table', 'mk-tabell', [huvud].concat(D.versions.slice(0, 12).map(function (v) {
      var st = v.versionCode === D.stable;
      return nod('tr', st ? 'nu' : null, [
        nod('td', null, ['b' + v.versionCode + ' · ' + v.versionName, st ? C.el('span', 'good small', ' stabil') : null]),
        C.el('td', null, tid(v.updated)), C.el('td', pa[v.versionCode] ? null : 'mk-ingen', (pa[v.versionCode] || []).join(', ') || '–'),
        nod('td', null, nod('div', 'adm-knappar', st ? knapp('Ta bort som stabil', 'fara', function () {
          bekrafta(this, 'Ja, ta bort som stabil', 'Enheter på Stabil får då inga uppdateringar.', function () { gor({ gor: 'stabil', versionCode: 0 }, 'Inget bygge är stabilt.'); });
        }) : knapp('Gör stabil', null, function () {
          var till = D.phones.filter(function (p) { return p.channel === 'stabil'; }).map(function (p) { return p.name; });
          bekrafta(this, 'Ja, gör b' + v.versionCode + ' stabilt', (till.length ? 'Går ut till ' + till.join(', ') + '.' : 'Ingen enhet har valt Stabil än.') + ' Enheter med Fjärrhjälp får det även själva på fredag från kl. 20, om de har ett äldre bygge.', function () { gor({ gor: 'stabil', versionCode: v.versionCode }, 'Bygge ' + v.versionCode + ' är nu stabilt.'); });
        })))
      ]);
    })))));
    C.fill('mk-versioner', delar);
  }

  /* ---------- Säkerhetskopior ---------- */
  function innehall(s) {
    if (!s) return '';
    var d = [];
    [['pages', 'sidor'], ['widgets', 'widgetar'], ['folders', 'mappar'], ['sorted', 'sorterade appar'], ['dock', 'i dockan'], ['feedWidgets', 'i flödet']].forEach(function (k) {
      if (Number(s[k[0]]) > 0) d.push(s[k[0]] + ' ' + k[1]);
    });
    if (s.theme) d.push('tema ' + s.theme);
    d.push(s.omfang >= 2 ? 'widgetarnas inställningar och plattans panel' : 'äldre kopia, utan widgetarnas inställningar');
    return d.join(', ');
  }
  /* En rad per enhet. Kopiorna visas när enheten öppnas, en enhet i taget (Niklas 2026-12-25). */
  function ritaKopior() {
    var delar = [C.el('p', 'muted small', 'En kopia tas varje dygn. De 30 senaste per enhet sparas, och de du ger ett namn sparas för alltid.')], per = {}, ordning = [];
    D.backups.forEach(function (b) { if (!per[b.deviceId]) { per[b.deviceId] = []; ordning.push(b.deviceId); } per[b.deviceId].push(b); });
    if (!ordning.length) delar.push(C.el('p', 'muted small', 'Inga kopior än. Tryck Ta kopia nu på en enhet.'));
    ordning.forEach(function (id) {
      var lista = per[id], oppen = kopiaEnhet === id;
      var b = nod('button', 'mk-grupp', [C.el('strong', null, namn(id)), C.el('span', 'muted small', lista.length + (lista.length === 1 ? ' kopia' : ' kopior') + ', senaste ' + tid(lista[0].created))]);
      b.type = 'button'; b.setAttribute('aria-expanded', String(oppen));
      b.addEventListener('click', function () {
        kopiaEnhet = oppen ? '' : id; kopiaAntal = 5; ritaKopior();
        Array.prototype.some.call(document.querySelectorAll('#mk-kopior .mk-grupp'), function (g, i) { if (ordning[i] === id) { g.focus({ preventScroll: true }); return true; } });
      });
      delar.push(b);
      if (oppen) delar.push(nod('div', 'mk-kopior', kopiaRader(lista)));
    });
    C.fill('mk-kopior', delar);
  }
  function kopiaRader(alla) {
    var delar = [];
    alla.slice(0, kopiaAntal).forEach(function (b) {
      var inp = C.el('input'); inp.type = 'text'; inp.maxLength = 80; inp.value = b.name; inp.placeholder = 'Automatisk, ge den ett namn'; inp.disabled = last();
      inp.setAttribute('aria-label', 'Namn på kopian från ' + tid(b.created));
      inp.addEventListener('change', function () { gor({ gor: 'kopiaNamn', id: b.id, name: inp.value }, inp.value.trim() ? 'Kopian sparas för alltid.' : 'Namnet är borttaget.'); });
      var mal = valj([['', 'Återställ till…']].concat(D.phones.map(function (p) { return [p.id, p.name]; })), '', function (id) {
        mal.value = '';
        if (!id) return;
        bekrafta(mal, 'Ja, ersätt allt på ' + namn(id), 'Med ' + namn(b.deviceId) + ', kopian från ' + tid(b.created) + '.', function () {
          gor({ gor: 'aterstall', id: b.id, device: id }, 'Återställningen görs när ' + namn(id) + ' synkar nästa gång.');
        });
      }, 'Återställ kopian till');
      var visa = knapp('Visa', null, function () { visaKopia(b); });
      visa.setAttribute('aria-label', 'Visa skärmarna i kopian från ' + tid(b.created));
      delar.push(nod('div', 'mk-kopia', [
        nod('div', null, [C.el('strong', null, tid(b.created)), C.el('span', 'muted small', ' · ' + storlek(b.size)), C.el('div', 'muted small', innehall(b.summary))]),
        nod('div', 'adm-knappar', [inp, visa, mal, knapp('Ta bort', 'fara', function () {
          bekrafta(this, 'Ja, ta bort', 'Kopian från ' + tid(b.created) + '.', function () { gor({ gor: 'kopiaTaBort', id: b.id }, 'Kopian är borttagen.'); });
        })])
      ]));
    });
    if (alla.length > kopiaAntal) delar.push(knapp('Visa fler (' + (alla.length - kopiaAntal) + ')', null, function () { kopiaAntal += 10; ritaKopior(); }));
    return delar;
  }

  /* Skärmarna i en kopia, innan den återställs (Niklas 2026-12-27). Ritas av kopiavisning.js bara ur kopian, inte ur det enheten har nu. */
  var kopiaRuta = null, kopiaSedd = '', kopiaVyer = {};
  function visaKopia(b, baraVisa) {
    if (!kopiaRuta) {
      var d = C.el('dialog', 'rc-dlg mk-dlg mk-kv'), x = C.el('button', 'kp-stang', '×');
      kopiaRuta = { dlg: d, vem: C.el('div', 'mk-vem'), kropp: C.el('div', 'mk-dlg-kropp'), fot: C.el('div', 'mk-kv-fot') };
      x.type = 'button'; x.setAttribute('aria-label', 'Stäng');
      x.addEventListener('click', function () { d.close(); });
      d.addEventListener('close', function () { kopiaSedd = ''; });
      d.append(nod('div', 'mk-dlg-topp', [kopiaRuta.vem, x]), kopiaRuta.kropp, kopiaRuta.fot);
      document.body.appendChild(d);
    }
    var r = kopiaRuta;
    kopiaSedd = b.id;
    r.dlg.setAttribute('aria-label', 'Kopian från ' + tid(b.created));
    r.vem.replaceChildren(C.el('strong', null, namn(b.deviceId)), C.el('span', 'muted small', 'Kopian från ' + tid(b.created) + (b.name ? ', ' + b.name : '')));
    r.fot.hidden = !!baraVisa;   // i guiden för ny telefon läggs kopian in därifrån, bara på den nya
    kopiaFot(b, '', '');
    function rita(vy) { if (kopiaSedd === b.id) r.kropp.replaceChildren(window.KopiaVisning.rita(vy, { platta: PLATTA.test(vy.model + ' ' + namn(b.deviceId)), aldre: !(b.summary && b.summary.omfang >= 2) })); }
    if (kopiaVyer[b.id]) rita(kopiaVyer[b.id]);
    else {
      r.kropp.replaceChildren(C.el('p', 'muted', 'Hämtar kopian…'));
      C.api('mobil', { gor: 'kopiaVisa', id: b.id }).then(function (s) {
        if (!s.kopia) throw new Error('Kopian kunde inte läsas.');
        kopiaVyer[b.id] = s.kopia; rita(s.kopia);
      }).catch(function (e) {
        if (kopiaSedd !== b.id) return;
        // Hubben eller launcherns backend har inte fått den här funktionen än. Kopian går att återställa ändå.
        var t = /Okänd åtgärd/.test(e.message) ? 'Hubben uppdaterar sig själv just nu. Prova igen om en kvart.'
          : /för gammal/.test(e.message) ? 'Tryck Publicera backend i kortet Bygge och backend, sedan går kopiorna att visa.' : e.message;
        r.kropp.replaceChildren(C.el('p', 'muted', t));
      });
    }
    r.dlg.showModal(); r.kropp.scrollTop = 0;
  }
  /* Återställ härifrån också: välj enhet, svara på frågan. Frågan och svaret står i rutan. */
  function kopiaFot(b, id, svar) {
    var f = kopiaRuta.fot;
    if (id) {
      f.replaceChildren(C.el('span', 'small', 'Ersätta allt på ' + namn(id) + ' med den här kopian?'), nod('div', 'adm-knappar', [
        knapp('Ja, återställ', 'prim', function () {
          f.replaceChildren(C.el('span', 'muted small', 'Sparar…'));
          gor({ gor: 'aterstall', id: b.id, device: id }, 'Återställningen görs när ' + namn(id) + ' synkar nästa gång.').then(function (s) {
            if (kopiaSedd === b.id) kopiaFot(b, '', s ? 'Beställd. Den görs när ' + namn(id) + ' synkar nästa gång.' : $('mk-fel').textContent || 'Gick inte, prova igen.');
          });
        }), knapp('Avbryt', null, function () { kopiaFot(b, '', ''); })]));
      return;
    }
    f.replaceChildren(C.el('span', 'muted small', svar), valj([['', 'Återställ till…']].concat(D.phones.map(function (p) { return [p.id, p.name]; })), '', function (v) { if (v) kopiaFot(b, v, ''); }, 'Återställ kopian till'));
    if (svar) f.firstChild.setAttribute('role', 'status');
  }

  /* ---------- Förhandsvisning: gk-admins preview i en ram utan tillgång till hubbens inloggning ---------- */
  function ritaVisning() {
    if (!D.phones.length) return;
    if (!visad || !enhet(visad)) visad = D.phones[0].id;
    C.fill('mk-visa-val', [valj(D.phones.map(function (p) { return [p.id, p.name]; }), visad, function (v) { visad = v; hamtaVisning(); }, 'Enhet att visa'),
      knapp('Visa', null, function () { delete visning[visad]; hamtaVisning(); })]);
  }
  function hamtaVisning() {
    var id = visad, ram = $('mk-ram');
    if (!ram.getAttribute('src')) ram.src = 'mobil-visning.html?v=173';
    ram.hidden = false;
    if (visning[id]) { skicka(); return; }
    $('mk-visa-not').textContent = 'Hämtar ' + namn(id) + '…';
    C.api('mobil', { gor: 'visning', device: id }).then(function (s) { ta(s); visning[id] = s.visning; if (visad === id) skicka(); })
      .catch(function (e) { $('mk-visa-not').textContent = e.message; });
  }
  function skicka() {
    var v = visning[visad];
    if (!v || !visningKlar) return;
    $('mk-ram').classList.toggle('platta', arPlatta(v));
    $('mk-ram').contentWindow.postMessage({ typ: 'visning', data: v, platta: arPlatta(v) }, '*');   // ramen har ingen egen adress (sandbox), innehållet är utan nycklar
    $('mk-visa-not').textContent = v.backup ? 'Från kopian ' + tid(v.backup.created) + '. Det är en efterbildning av launchern med bokstäver som ikoner, inte en skärmbild.'
      : 'Enheten har ingen kopia än, så hemskärmen visas tom. Tryck Ta kopia nu under Enheter.';
  }
  window.addEventListener('message', function (e) {
    if (!$('mk-ram') || e.source !== $('mk-ram').contentWindow || !e.data || e.data.typ !== 'visning-klar') return;
    visningKlar = true; skicka();
  });

  /* ---------- Launcherns backend ---------- */
  /* Gör nyaste stabil skickar inte ut något: enheterna på Stabil får bygget på fredag. Så länge någon av dem saknar det finns knappen
     Skicka ut nu, som inte väntar till fredag (Niklas 2026-12-27). Svaret står vid knapparna. */
  var snabbSvar = '', snabbFel = false, snabbUte = 0;
  function ritaSnabb() {
    var v = D && D.versions[0];
    if (!v) { C.fill('mk-snabb', []); return; }
    var kod = v.versionCode, stabil = D.stable, knappar = [], text = '';
    // De som har låsts till ett äldre bygge får det inte och räknas inte
    var kvar = stabil ? telefoner().filter(function (p) { return p.channel === 'stabil' && nasta(p).mal === stabil; }).map(function (p) { return p.name; }) : [], vilka = kvar.join(', ').replace(/, ([^,]*)$/, ' och $1');
    function gorStabil(nr, direkt) {
      snabbSvar = '';
      gor({ gor: 'stabil', versionCode: nr, direkt: direkt }).then(function (s) {
        snabbFel = !s;
        if (s && s.direkt) snabbUte = nr;
        snabbSvar = !s ? 'Gick inte, prova igen.' : direkt && !s.direkt ? 'Hubben uppdaterar sig själv just nu, tryck igen om en kvart.' : '';
        ritaSnabb();
      });
    }
    if (kvar.length) text = 'b' + stabil + ' är stabilt. ' + (snabbUte === stabil ? 'På väg ut till ' + vilka + ', så fort skärmen är släckt och wifi finns.' : vilka + ' får det på fredag från kl. 20.');
    else if (stabil === kod) text = 'b' + kod + ' är stabilt och finns på alla enheter på Stabil.';
    if (kvar.length && snabbUte !== stabil) knappar.push(knapp('Skicka ut b' + stabil + ' nu…', null, function () {
      bekrafta(this, 'Ja, skicka ut nu', vilka + ' tar det så fort skärmen är släckt och wifi finns. Kräver Fjärrhjälp på enheten.', function () { gorStabil(stabil, true); });
    }));
    if (stabil !== kod) knappar.push(knapp('Gör nyaste stabil, b' + kod + '…', null, function () {
      bekrafta(this, 'Ja, gör b' + kod + ' stabilt', 'Enheterna på Stabil får det på fredag från kl. 20.', function () { gorStabil(kod, false); });
    }));
    C.fill('mk-snabb', [C.el('h3', 'adm-grupp', 'Stabilt bygge'), nod('div', 'adm-knappar', [text ? C.el('span', 'muted small', text) : null].concat(knappar)), snabbSvar ? C.el('p', 'small ' + (snabbFel ? 'bad' : 'warn'), snabbSvar) : null].filter(Boolean));
  }

  var backendTid = 0, backendPa = false, backendVantar = false;   // ett eget tryck i rutan är på väg, eller sidan väntar på att laddas om
  function ritaBackend(b) {
    backendSparad = false;
    var delar, aktuell = !!b && !b.error && !b.vantar && (!!b.klart || !!b.github && b.liveSha === b.github.sha);
    backendVantar = !!(b && b.vantar);
    if (!b || b.klart) delar = [b ? C.el('span', 'small good', b.klart) : null, b && b.vantar ? knapp('Ladda om sidan', 'prim', function () { laddaOm(b.klart); }) : knapp('Kontrollera', null, function () { backend('backend', 'Kontrollerar…'); })];
    else {
      var text = b.error ? b.error : (b.message ? b.message + ' ' : '') + (aktuell ? '' : 'Det finns en nyare backend på GitHub' + (b.github && b.github.msg ? ': ' + b.github.msg : '') + '.');
      delar = [text ? C.el('span', 'small' + (b.error ? ' bad' : ''), text) : null, knapp('Kontrollera', null, function () { backend('backend', 'Kontrollerar…'); }),
        knapp('Publicera backend', b.github && b.liveSha !== b.github.sha ? 'prim' : null, function () {
          bekrafta(this, 'Ja, publicera', 'Alla telefoner använder den direkt.', function () { backend('backendPublicera', 'Publicerar, det tar upp till en minut…'); });
        })];
    }
    // Samma gröna bock som raderna under, längst till höger (Niklas 2026-12-27)
    if (aktuell) delar.push(nod('span', 'mk-aktuell mk-klar', ['Aktuell', bock()]));
    delar.forEach(function (x) { if (x && x.tagName === 'BUTTON') fri(x); });   // hör inte till enheternas uppgifter
    C.fill('mk-backend', [nod('div', 'adm-knappar', delar)]);
  }
  function backend(g, t) {
    fel(''); C.fill('mk-backend', [C.el('p', 'muted small', t)]);
    backendPa = true;
    C.api('mobil', { gor: g }).then(function (s) {
      backendPa = false;
      var b = s.backend; minnsBackend(b);
      if (g !== 'backendPublicera' || !b || b.error || !b.github || b.liveSha !== b.github.sha) { ritaBackend(b); return; }
      var text = 'Publicerat. ' + (b.message || '');
      if (osparat()) { ritaBackend({ klart: text + ' Ladda om när du är klar med det du håller på med.', vantar: true }); return; }
      ritaBackend({ klart: text + ' Sidan laddas om…' });
      setTimeout(function () { if (osparat()) ritaBackend({ klart: text, vantar: true }); else laddaOm(text); }, 1500);
    }).catch(function (e) { backendPa = false; ritaBackend({ error: e.message }); });
  }
  /* Uppdateringsknappen: samma kontroll, men den rör inte rutan medan något där är på väg eller ska bekräftas. */
  function kollaBackend() {
    function ledig() { return !backendPa && !backendVantar && !document.querySelector('#mk-backend .mk-ja'); }
    if (!ledig()) return Promise.resolve(true);
    return C.api('mobil', { gor: 'backend' }).then(function (s) {
      minnsBackend(s.backend);
      if (ledig()) ritaBackend(s.backend);
      return !!s.backend && !s.backend.error;
    }).catch(function () { if (backendSparad && ledig()) ritaBackend(null); return false; });   // en bock som inte gått att kontrollera får inte stå kvar
  }
  /* Efter en publicering laddas sidan om av sig själv (Niklas 2026-12-27), men aldrig ifrån något som är öppet eller halvskrivet. */
  function osparat() {
    var a = document.activeElement;
    if (upptagen || fraga || a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) return true;
    if (Object.keys(utkast).some(function (k) { return enhet(k) || utkast[k].length; }) || Object.keys(namnPa).some(function (k) { return namnPa[k]; })) return true;
    if (document.querySelector('dialog[open], .mk-ja')) return true;
    return Array.prototype.some.call(document.querySelectorAll('[role="dialog"], textarea, input:not([type]), input[type="text"], input[type="number"]'), function (x) {
      return x.offsetParent && (x.getAttribute('role') === 'dialog' || x.value !== x.defaultValue);
    });
  }
  var PUBLICERAT = 'hub:publicerat';
  function laddaOm(text) {
    try { sessionStorage.setItem(PUBLICERAT, JSON.stringify({ t: Date.now(), text: text })); } catch (e) { /* fullt */ }
    location.reload();
  }
  /* Första gången efter omladdningen: säg att det är klart och visa kortet igen. */
  function efterPublicering() {
    var p = null;
    try { p = JSON.parse(sessionStorage.getItem(PUBLICERAT) || 'null'); sessionStorage.removeItem(PUBLICERAT); } catch (e) { /* trasig */ }
    if (!p || Date.now() - p.t > 60000) return null;
    ritaBackend({ klart: p.text });
    return function () { requestAnimationFrame(function () { $('mk-backend').closest('.kort').scrollIntoView({ block: 'nearest' }); }); };
  }

  function rita() {
    ritaNya();
    if (!D) return;
    slaUppModeller();
    ritaAppen(); ritaSnabb(); ritaKommande(); ritaEnheter(); ritaVersioner(); ritaKopior(); ritaVisning();
    window.HubByt.rita();
  }

  function kollaNya() {
    clearTimeout(timer);
    if (!synlig) return;
    timer = setTimeout(function () {
      if (document.hidden || upptagen) { kollaNya(); return; }
      // Medan felsökningen är på väg på eller av läses allt, så att raden ändras av sig själv. Annars bara nya enheter.
      var vantarAdb = D && D.phones.some(function (p) { return /vantar|stoppas/.test(felsokLage(p)); });
      if (vantarAdb) hamtaHjalp();   // ringen ska följa med, och listan hämtas från launcherns backend som svarar långsammare
      var allt = sparad();   // första hämtningen gick inte: försök igen tills det färska finns
      C.api('mobil', { gor: vantarAdb || allt ? 'las' : 'nya', medHjalp: !vantarAdb }).then(function (s) {
        if (s.hjalp) taHjalp(s.hjalp); else if (!vantarAdb) hamtaHjalp();   // en äldre backend svarar utan
        var foreRonny = JSON.stringify(RONNYHUB), fore = JSON.stringify(NYA.map(function (n) { return [n.ref, n.status]; })), foreAdb = D && JSON.stringify(D.phones.map(function (p) { return p.felsok; }));
        if (upptagen) return;   // ett tryck under tiden har ett nyare svar på väg
        if (skriver()) delete s.mobil;
        ta(s);
        if (allt && s.mobil) { not(''); rita(); return; }
        if (s.mobil && JSON.stringify(D.phones.map(function (p) { return p.felsok; })) !== foreAdb || D && !skriver() && !fraga && JSON.stringify(RONNYHUB) !== foreRonny) ritaEnheter();
        if (JSON.stringify(NYA.map(function (n) { return [n.ref, n.status]; })) !== fore) { ritaNya(); slaUppModeller(); window.HubByt.rita(); }
      }).catch(function () {}).then(kollaNya);
    }, 20000);
  }

  /* ---------- Kortet Uppkopplade enheter på Översikt (Niklas 2026-12-27) ---------- */
  /* Egen kopia av listorna, så att Mobilkontroll aldrig ritas om eller får gamla svar härifrån. Sparas lokalt utan platser och
     nycklar, så att kortet syns direkt. Launcherns lista är långsam och hämtas högst var tionde minut, Fjärrhjälps varannan. */
  var KORT_NYCKEL = 'hub:enheter', K = null, kortTimer = null, kortVy = '', kortAgare = false, kortHamtar = false, kortForsok = 0, kortFel = '', onskad = '';
  try { K = JSON.parse(localStorage.getItem(KORT_NYCKEL) || 'null'); } catch (e) { K = null; }
  K = K || {};
  function hamtaListan(klart) {
    if (listan) return;
    fetch('enheter/modeller.json?v=1').then(function (r) { return r.ok ? r.json() : {}; }).then(function (m) { MODELLER = m; }).catch(function () {}).then(function () { listan = true; klart(); });
  }
  function hamtaVersion(klart) {
    fetch('hjalp/version.json', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (v) { HJVER = v; klart(); }).catch(function () {});
    fetch('app/version.json', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (v) { APPVER = v; klart(); }).catch(function () {});
    fetch('telefon/version.json', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (v) { TELVER = v; klart(); }).catch(function () {});
  }
  function plocka(o, falt) { var ut = {}; falt.forEach(function (f) { if (o[f] !== undefined) ut[f] = o[f]; }); return ut; }
  /* En enhets läge ur launcherns lista (p) och Fjärrhjälp (e). Samma uppgifter i Uppkopplade enheter och i Fjärrhjälps Vald enhet. */
  function radAv(namnet, p, e, r, oppna) {
    var l = e && e.lage, h = e && (l ? l.tid : e.sedd) || 0, t = p && p.seen ? new Date(p.seen).getTime() || 0 : 0;
    var senast = Math.max(h, t), alder = Date.now() - senast, ur = l && h >= t && l.batteri >= 0;
    // Fjärrhjälp säger själv när den frågar igen (upp till en kvart i vila), launchern har ingen sådan tid
    var uppe = alder < Math.max(15 * 60000, l ? (l.nasta || 180) * 1000 + 180000 : 0);
    var brist = e && !e.av && window.HubHjalp.brist(e);
    // Som i Mobilkontroll: Fjärrhjälp vet vilket bygge som är inlagt även när launchern inte har hört av sig
    var bygge = Math.max(p && p.versionCode || 0, harAppar(e)['se.grutek.launcher'] || 0);
    return {
      id: p ? p.id : e.id, p: p, e: e, bygge: bygge, kanal: p ? (p.channel === 'stabil' ? 'stabil' : 'beta') : e.grupp === 'ronny' ? e.kanal : '', hub: !p && l && (l.appar || {})['se.ronnyhub.launcher'] || 0, nasta: p && K.d ? nasta(Object.assign({}, p, { versionCode: bygge }), K.d) : {},
      android: String(p && p.android || l && l.android || '–').replace(/\s*\(.*/, ''), kopia: p ? (K.kopior || {})[p.id] : null,
      namn: namnet, bildAv: p || { model: e.modell, name: namnet }, uppe: uppe, tyst: alder > 864e5, senast: senast,
      batteri: ur ? l.batteri : p ? p.battery : null, laddar: ur ? l.laddar : !!(p && p.charging), ring: r,
      obs: p && p.franko ? 'Kopplas från' : brist ? 'Fjärrhjälp behöver ses över' : '', oppna: oppna
    };
  }
  /* En rad per apparat: Fjärrhjälp hör av sig oftast, launchern vet namnet. Ett extra konto på samma platta är ingen egen apparat. */
  function kortRader(hj) {
    var tel = K.tel || [], tagna = {};
    function lika(a, b) { return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase(); }
    var rader = tel.filter(function (p) {
      return !p.sekundar || !tel.some(function (q) { return !q.sekundar && lika(q.model, p.model); });
    }).map(function (p) {
      var e = hjalpEnhet(p, hj);
      if (e === 'flera' || e && e.status !== 'godkand') e = null;
      if (e) tagna[e.id] = true;
      return radAv(p.name, p, e, ring(p, hj), function () { onskad = p.id; location.hash = 'launcher'; });
    });
    // Ronnys platta har ingen GK Launcher och finns bara i Fjärrhjälp
    hj.forEach(function (e) {
      if (e.status !== 'godkand' || tagna[e.id] || e.grupp !== 'ronny' && tel.some(function (p) { return lika(p.model, e.modell); })) return;
      rader.push(radAv(e.namn || modell({ model: e.modell }), null, e, window.HubHjalp.ring(e), function () { window.HubHjalp.visa(e); }));
    });
    return rader;
  }
  function kortStatus(r) { return r.uppe ? 'Uppkopplad' : r.senast ? 'Hördes av ' + sedan(r.senast) : 'Har inte hört av sig'; }
  /* Visningarna i kugghjulet (Niklas 2026-12-27): enheterna bläddras med samma ram och rörelser som staplade kort (stapel.js).
     Kortet kan självt ligga i en stapel, så det som börjar i den inre ramen stannar där. */
  var ENHETSSORTER = ['karusell', 'trumma', 'kortlek', 'svep'], enhetNu = '', enhetOppna = null;
  function enhetsStapel(sort, rader, rutor) {
    var st = window.HubStapel.skapa('enheter', { nu: function (id) { enhetNu = id; } });
    st.el.classList.add('mk-ov-stapel');
    st.el.setAttribute('aria-label', 'Enheter');
    st.el.querySelectorAll('.kort-horn').forEach(function (x) { x.remove(); });
    st.el.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    st.uppdatera({ typ: sort, ids: rader.map(function (r) { return r.id; }), els: rutor, namn: rader.map(function (r) { return r.namn; }), nu: enhetNu });
    return st.el;
  }
  function enhetsRader(rader, rutor) {
    var oppna = enhetOppna || {};
    if (!enhetOppna) oppna[rader[0].id] = true;   // den första är öppen tills någon har valt själv
    return nod('div', 'mk-ov rader', rader.map(function (r, i) {
      var b = nod('button', 'mk-grupp mk-ov-namnrad', [C.el('i', 'mk-ov-prick ' + (r.ring || r.tyst ? 'warn' : r.uppe ? 'good' : 'muted')), C.el('strong', null, r.namn), r.batteri == null ? null : C.el('span', 'muted small', r.batteri + ' %')]);
      function visa() { b.setAttribute('aria-expanded', String(!!oppna[r.id])); rutor[i].hidden = !oppna[r.id]; }
      b.type = 'button';
      b.addEventListener('click', function () { enhetOppna = oppna; oppna[r.id] = !oppna[r.id]; visa(); if (window.HubKort) window.HubKort.layout('now'); });
      visa();
      return nod('div', null, [b, rutor[i]]);
    }));
  }
  /* iRad: batteriet står bland de andra uppgifterna, med rubrik (Vald enhet, Niklas 2026-12-27: allt i linje). */
  function enhetsdelar(r, iRad) {
    var samtal = samtalFakta(r.p, r.e), m = modell(r.bildAv), laddar = r.laddar ? C.el('span', 'good small', 'laddar') : null;
    return [
      nod('span', 'mk-ov-topp', [
        bild(r.bildAv),
        nod('span', 'mk-ov-vem', [
          nod('span', 'mk-namn', [C.el('strong', null, r.namn), r.kanal ? C.el('span', 'mk-beta' + (r.kanal === 'stabil' ? ' mk-stabil' : ''), r.kanal === 'stabil' ? 'Stabil' : 'Beta') : null]),
          m !== r.namn ? C.el('span', 'muted small', m) : null,
          nod('span', 'small ' + (r.uppe ? 'good' : r.tyst ? 'warn' : 'muted'), [C.el('i', 'mk-ov-prick'), kortStatus(r)]),
          r.mer ? C.el('span', 'muted small', r.mer) : null,
          r.ring ? C.el('span', 'small mk-ringtext ' + r.ring[0], r.ring[1]) : null,
          r.obs ? C.el('span', 'small warn', r.obs) : null
        ]),
        iRad || r.batteri == null ? null : nod('span', 'mk-ov-batt mk-varde', [batteri({ battery: r.batteri }), laddar])
      ]),
      nod('span', 'mk-ov-data' + (samtal ? ' mk-sex' : ''), [
        iRad ? fakta('Batteri', batteri({ battery: r.batteri }), laddar) : null,
        r.hub ? fakta('Ronnys Hub', '1.0.' + r.hub) : fakta('Bygge', r.bygge ? 'b' + r.bygge : '–', r.nasta.mal ? C.el('span', 'warn small', 'b' + r.nasta.mal + ' väntar') : r.nasta.bra ? C.el('span', 'good small', 'senaste') : null),
        hjalpVersion(r.e),
        samtal,
        fakta('Android', r.android),
        fakta('Kopia', r.p ? r.kopia ? sedan(r.kopia) : 'ingen' : '–')
      ])
    ];
  }
  function ritaKort() {
    var h = (HubKort.visad('now', 'enheter') || document.createElement('i')).querySelector('.ovs');
    if (!h || !C) return;
    var kort = h.closest('.kort'), rader = kortAgare ? kortRader(K.hj || []) : [];
    var text = !kortAgare ? 'Bara ägaren ser enheterna.' : !K.telTid && !kortFel ? 'Hämtar enheterna …' : rader.length ? '' : kortFel || 'Ingen enhet är kopplad än.';   // utan launcherns lista saknas namnen
    var liten = kort.dataset.storlek === 'liten', vald = window.HubVisning.vald(h);
    var marke = JSON.stringify([text, kortFel, liten, vald, rader.map(function (r) { return [r.namn, modell(r.bildAv), kortStatus(r), r.tyst, r.batteri, r.laddar, r.ring, r.obs, r.bygge, r.nasta, r.android, r.kanal, r.hub, r.kopia && sedan(r.kopia), hjalpVersion(r.e).innerHTML, (samtalFakta(r.p, r.e) || {}).innerHTML]; })]);
    if (h.dataset.marke === marke && h.firstChild || h.querySelector('.stapel.ror')) return;   // inget nytt, eller någon bläddrar just nu: låt fokus och animationer vara
    h.dataset.marke = marke;
    if (text) { if (window.HubDiagram) window.HubDiagram.stoppaVaxla(h); h.replaceChildren(C.el('p', 'muted', text)); return; }
    var uppe = rader.filter(function (r) { return r.uppe; }).length;
    var under = 'av ' + rader.length + (rader.length === 1 ? ' enhet uppkopplad' : ' enheter uppkopplade');
    function batt(r) { return r.batteri == null ? '' : 'Batteri ' + r.batteri + ' %' + (r.laddar ? ', laddar' : ''); }
    var m = { varde: String(uppe), under: under, rader: rader.map(function (r) {
      return { cls: r.ring || r.obs || r.tyst ? 'ins-varning' : r.uppe ? 'ins-bra' : '', tagg: r.uppe ? 'Uppe' : 'Vilar', text: r.namn,
        detalj: [r.uppe ? '' : kortStatus(r), r.ring && r.ring[1], r.obs, batt(r)].filter(Boolean).join(' · ') };
    }) };
    if (liten && vald !== 'växlande') vald = 'nyckeltal';
    if (/^(nyckeltal|växlande)$/.test(vald) && window.HubVisning.rita(h, m, vald)) return;
    if (window.HubDiagram) window.HubDiagram.stoppaVaxla(h);
    var rutor = rader.map(function (r) {
      var b = nod('button', 'mk-ov-ruta' + (r.ring ? ' ring-' + r.ring[0] : ''), enhetsdelar(r));
      b.type = 'button'; b.title = 'Öppna ' + r.namn;
      b.addEventListener('click', r.oppna);
      return b;
    });
    var sort = rader.length > 1 && ENHETSSORTER.indexOf(vald) >= 0 ? vald : '';
    h.replaceChildren(sort ? enhetsStapel(sort, rader, rutor) : vald === 'namnrader' ? enhetsRader(rader, rutor) : nod('div', 'mk-ov' + (vald === 'lista' ? ' lista' : ' bredvid'), rutor),
      C.el('div', 'muted small', uppe + ' ' + under + (kortFel ? '. ' + kortFel : '')));
  }
  function taLauncher(s) {
    K.telTid = Date.now();
    if (s.modeller) K.namn = s.modeller;
    K.tel = (s.mobil && s.mobil.phones || []).map(function (p) { return plocka(p, ['id', 'name', 'model', 'seen', 'battery', 'charging', 'sekundar', 'felsok', 'franko', 'versionCode', 'telefon', 'android', 'channel', 'update']); });
    var d = s.mobil || {}, kopior = {};
    K.d = { stable: d.stable, policy: d.policy || {}, versions: (d.versions || []).slice(0, 12).map(function (v) { return plocka(v, ['versionCode', 'versionName']); }) };
    (d.backups || []).forEach(function (b) { if (!kopior[b.deviceId]) kopior[b.deviceId] = b.created; });   // nyaste först
    K.kopior = kopior;
    Object.assign(NAMN, K.namn);
  }
  function sparaKort() { try { localStorage.setItem(KORT_NYCKEL, JSON.stringify(K)); } catch (e) { /* fullt */ } }
  function hamtaKort() {
    var nu = Date.now(), tel = !K.d || nu - (K.telTid || 0) > 10 * 60000, hj = nu - (K.hjTid || 0) > 2 * 60000;
    if (kortHamtar || !tel && !hj || nu - kortForsok < 60000) return;
    kortHamtar = true; kortForsok = nu;
    if (tel) hamtaVersion(ritaKort);
    var lopp = K, fel = '';   // efter en utloggning är K en annan, då kastas svaret
    function klart(fn) { return function (s) { if (K === lopp) { fn(s); ritaKort(); } }; }
    function miss(e) { fel = 'Gick inte att hämta: ' + e.message; }
    Promise.all([
      hj && C.api('hjalpAgare', { gor: 'las' }).then(klart(function (s) {
        K.hjTid = Date.now();
        K.hj = (s.enheter || []).map(function (e) { return plocka(e, ['id', 'namn', 'grupp', 'modell', 'status', 'av', 'kanal', 'sedd', 'lage', 'kand', 'styr']); });
      })).catch(miss),
      tel && C.api('mobil', { gor: 'las' }).then(klart(function (s) {
        taLauncher(s);
      })).catch(miss)
    ]).then(function () {
      kortHamtar = false;
      if (K !== lopp) return;
      kortFel = fel;
      sparaKort();
      ritaKort();
      if (kortVy === 'now' && window.HubKort) window.HubKort.layout('now');   // höjden följer antalet rader
    });
  }

  /* Samlad info bakom ikonen på kortet Enheter på Översikt (kortinfo.js) */
  window.HubKortInfo.reg(['now.enheter'], function () {
    if (!kortAgare) return { rader: [['Enheter', 'Bara ägaren ser dem']] };
    var l = K.telTid ? kortRader(K.hj || []) : [], uppe = l.filter(function (r) { return r.uppe; }).length, laga = l.filter(function (r) { return r.batteri != null && r.batteri <= 20 && !r.laddar; });
    var vantar = l.filter(function (r) { return r.nasta.mal; }), obs = l.filter(function (r) { return r.obs || r.ring; }), utan = l.filter(function (r) { return r.p && !r.kopia; });
    function namn(x) { return x.map(function (r) { return r.namn; }).join(', '); }
    return {
      tal: l.length ? [[uppe + ' av ' + l.length, 'uppkopplade'], [String(vantar.length), 'väntar på uppdatering'], [String(obs.length), 'att se över', obs.length ? 'obs' : 'bra']] : [],
      rader: l.length ? [['Lågt batteri', laga.length ? namn(laga) : 'Ingen', laga.length ? 'obs' : ''], vantar.length ? ['Får ny version', namn(vantar)] : null, obs.length ? ['Se över', namn(obs), 'obs'] : null,
        ['Utan säkerhetskopia', utan.length ? namn(utan) : 'Ingen', utan.length ? 'obs' : '']] : [],
      kallor: [window.HubKortInfo.kalla('GK Launcher', K.telTid, kortFel), window.HubKortInfo.kalla('Fjärrhjälp', K.hjTid, kortFel)]
    };
  });

  window.HubMobil = {
    /* Launcherns namn på en enhet, när listan är hämtad. */
    namn: function (id) { var p = D && enhet(id); return p ? p.name : ''; },
    /* Till sidorna Savidden-appen och Samtal-appen: enheterna och krysset, utan resten av Mobilkontroll. */
    appen: function (core) {
      C = core; synlig = true;
      lasSparat();
      hamtaVersion(ritaAppen); hamtaHjalp(); ritaAppen();
      return C.api('mobil', { gor: 'las' }).then(function (s) { if (s.mobil) ta(s); else throw new Error('Launcherns backend är inte inställd i hubben.'); });
    },
    bekrafta: bekrafta,
    kort: function (core, vy, agare) {
      C = core; kortVy = vy; kortAgare = agare;
      if (vy !== 'now') return;
      if (agare) {
        NAMN = Object.assign({}, K.namn, NAMN);
        hamtaListan(ritaKort); hamtaKort();
        if (!kortTimer) kortTimer = setInterval(function () { if (!document.hidden && kortVy === 'now' && kortAgare) { hamtaKort(); ritaKort(); } }, 60000);
      }
      ritaKort();
    },
    /* Vid utloggning: inget om enheterna får ligga kvar till nästa inloggning. */
    glom: function () { window.HubByt.glom(); K = {}; D = HJ = BACK = null; HJT = 0; NYA = []; RONNYHUB = []; RULL = {}; clearTimeout(sparTimer); localStorage.removeItem(SPAR_NYCKEL); karta = { nyckel: '', el: null }; localStorage.removeItem(KORT_NYCKEL); kortAgare = false; kortForsok = 0; kortFel = ''; onskad = ''; ritaKort(); },
    load: function (core) {
      C = core; synlig = true; fel(''); not('Hämtar…');
      var visaKortet = efterPublicering(), klara = 0;
      lasSparat();
      if (!$('mk-backend').firstChild) { ritaBackend(BACK); backendSparad = !!BACK; }
      if (sparad()) {
        rita(); snurra(true);
        if (onskad && enhet(onskad)) { oppnaRuta(onskad); onskad = ''; }
        not('Visar uppgifterna från ' + tid(D.sparad) + ' medan nya hämtas…');
      }
      function klar() { if (++klara === 2) snurra(false); }
      // Bocken ska synas utan ett tryck. Högst var tionde minut, och inte precis efter en publicering, då den redan står där.
      if (visaKortet) backendTid = Date.now();
      else if (Date.now() - backendTid > 600000) { backendTid = Date.now(); kollaBackend().then(function (ok) { if (!ok) backendTid = 0; }); }
      ritaSpar();
      hamtaListan(function () { if (D) rita(); });
      hamtaHjalp().then(klar);
      hamtaVersion(function () { ritaSpar(); spara(); if (D && !upptagen && !fraga) ritaEnheter(); });
      C.api('mobil', { gor: 'las' }).then(function (s) {
        if (s.configured === false) { not('Inte inställt: LAUNCHER_ADMIN_URL och LAUNCHER_BUILD_KEY saknas i hubben.'); return; }
        ta(s); not(''); rita();
        if (visaKortet) visaKortet();
        if (onskad && synlig && enhet(onskad)) oppnaRuta(onskad);
        onskad = '';
      }).catch(function (e) { not(sparad() ? 'Visar uppgifterna från ' + tid(D.sparad) + '. Nya gick inte att hämta: ' + e.message : e.message); }).then(function () { klar(); kollaNya(); });
    },
    /* När ett APK-bygge blivit klart: versionerna och enheterna läses om. */
    lasOm: function () {
      if (!synlig || upptagen) return Promise.resolve(true);
      return C.api('mobil', { gor: 'las' }).then(function (s) {
        if (upptagen || !synlig) return true;
        ta(s);
        if (!skriver() && !fraga && !document.querySelector('.mk-ja')) rita();
        return true;
      }).catch(function () { return false; });
    },
    /* Uppdateringsknappen i Bygge och backend: allt kortet visar läses om. Svarar true när allt gick att läsa. */
    kolla: function () {
      hamtaVersion(ritaSpar);
      if ((HJ || []).some(function (e) { return e.status === 'godkand' && e.grupp === 'ronny'; })) window.HubHjalp.hamtaRonny(ronnyHamtad, true);
      return Promise.all([window.HubMobil.lasOm(), kollaBackend(), hamtaHjalp()]).then(function (s) { return s[0] && s[1]; });
    },
    /* Uppdateringsknappen på Enheter: läser läget nu och följer sedan enheterna tills de har hört av sig. */
    stamAv: function () {
      hamtaVersion(function () { if (D && !skriver() && !fraga && !upptagen) ritaEnheter(); });
      var start = Date.now();
      return Promise.all([window.HubMobil.lasOm(), hamtaHjalp()]).then(function (s) {
        if (!synlig || !D) return false;
        if (avstamning) clearTimeout(avstamning.timer);
        avstamning = { start: start, fore: {}, timer: null };
        D.phones.forEach(function (p) { avstamning.fore[p.id] = hordes(p).tid; });
        foljAvstamning();
        return s[0] && s[1];
      });
    },
    /* Till Fjärrhjälp: vilket bygge enheten ska ha enligt sin kanal och spärr. Ägarens konto bestämmer, appen är gemensam för alla konton. */
    uppdatering: function (core, e) {
      var lopp = K;
      return core.api('mobil', { gor: 'las' }).then(function (s) {
        ta(s);
        if (s.mobil && K === lopp) { taLauncher(s); sparaKort(); }   // efter en utloggning kastas svaret
        if (e.grupp === 'ovriga') return D && D.stable ? { mal: D.stable, stabil: D.stable } : { text: 'Inget bygge är stabilt än', stabil: 0 };   // aldrig betor
        var m = e.modell.trim().toLowerCase(), lika = D ? D.phones.filter(function (p) { return !p.sekundar && String(p.model || '').trim().toLowerCase() === m; }) : [];
        return lika.length === 1 ? Object.assign(nasta(lika[0]), { stabil: D.stable || 0 }) : lika.length ? { text: 'Flera enheter av samma modell, uppdatera på enheten' } : {};
      });
    },
    /* Till Vald enhet i Fjärrhjälp: samma uppgifter som Uppkopplade enheter visar (Niklas 2026-12-27), men med Fjärrhjälps egna färska lista
       och senaste version. Launcherns del kommer med svaret i uppdatering ovan, så inget extra hämtas. */
    enhetsinfo: function (core, e, lista, version, olast, pin) {
      C = core; HJVER = version || HJVER;
      NAMN = Object.assign({}, K.namn, NAMN);
      var namnet = e.namn || modell({ model: e.modell }), r = kortRader(lista).filter(function (x) { return x.e && x.e.id === e.id; })[0] || radAv(namnet, null, e, window.HubHjalp.ring(e));
      r.namn = namnet;
      r.obs = r.p && r.p.franko ? 'Kopplas från' : '';   // vad som är fel står i klartext under
      r.mer = [r.uppe ? 'hördes av ' + sedan(r.senast) : '', e.lage ? e.lage.wifi ? 'wifi' : 'inget wifi, bara mobilnät' : ''].filter(Boolean).join(' · ');
      var delar = enhetsdelar(r, true);
      if (pin) delar[1].appendChild(fakta('PIN-kod', pin.finns ? C.el('span', 'mk-stampel' + (pin.varde.length > 5 ? ' lang' : ''), pin.varde) : pin.varde, pin.under && C.el('span', 'warn small', pin.under)));
      if (olast) delar[1].appendChild(fakta('Olåst till', olast));
      return delar;
    },
    /* Senaste position till Ring och meddela. Läses ur svaret i minnet och sparas aldrig lokalt. */
    position: function (core, e, lista) {
      C = core;
      function text(t) { return C.el('p', 'muted small', t); }
      if (e.grupp === 'ronny') return [text('Plattan skickar ingen position. Den kommer från GK Launcher, som inte finns på den.')];
      if (!D || sparad()) return [text('Hämtar positionen …')];
      var egna = D.phones.filter(function (p) { var h = hjalpEnhet(p, lista); return h && h.id === e.id; });   // även ett extra konto på samma platta
      if (!egna.length) return [text('Enheten finns inte bland launcherns enheter, så positionen är okänd.')];
      var l = egna.map(function (p) { return p.plats; }).filter(Boolean).sort(function (a, b) { return new Date(b.t) - new Date(a.t); })[0];
      if (!l) return [text('Delas inte. Slås på på enheten, under Inställningar, System, Senaste position.')];
      var kalla = C.el('span', 'mk-kartkalla muted', '© OpenStreetMap, CARTO');
      return [nod('div', 'mk-kartram', [ritaKarta(l), kalla]), platsText(l)];
    },
    hamtaListan: hamtaListan,
    stang: function () { synlig = false; $('mk-not-topp').hidden = true; clearTimeout(timer); if (ruta && ruta.dlg.open) ruta.dlg.close(); window.HubByt.stang(); }
  };
})();
