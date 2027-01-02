/* Teman för alla avdelningar (Niklas 2026-12-17): Mörk (som förut), Ljus och Dynamisk, där bakgrunden
 * pendlar mjukt mellan färger man väljer själv. Jessis tema (2026-12-25) är Dynamisk i fasta lila toner. Grafit (2026-12-25) är en ljusare mörk, efter Bonway Fordonshanterings Grafit. Skiffer (2026-12-30) är Grafit i mörkt gråblått, som i launchern. Väljs i toppmenyn bakom prickarna (och i svepmenyn på mobilen).
 * Jessis tema+ (jessi2, 2026-12-30) har samma färger som Jessis tema men det nya ljuset: på html står data-tema="jessi" för båda och data-ny bara för det nya.
 * Dynamisk 2.0+ (dyn2, 2027-01-02): fem färger som byts av sig själva och egna rörelser, dyn2.js och dyn2.css som hämtas först när temat väljs. På html står data-tema="dyn" och data-dyn2,
 * så allt som gäller Dynamisk gäller även där. GK Admin får bara data-tema="dyn" i de fem färgerna.
 * REGEL: Jessis tema (jessi) ska se ut som det alltid har gjort. Allt nytt i utseendet får [data-ny] i stilmallen.
 * Laddas i <head> utan defer så att rätt tema sitter innan sidan ritas (ingen blinkning).
 * Temat följer kontot (Niklas 2026-12-30): DELADE teman byts på personens alla enheter, se Kontot nedan.
 * Sparas i localStorage: hub:tema = mork|grafit|skiffer|ljus|dyn|jessi|jessi2|dyn2, hub:tema:farger = ["#rrggbb", ...], hub:tema:farger2 = de fem i Dynamisk 2.0+. */
(function () {
  'use strict';
  var NYCKEL = 'hub:tema', FNYCKEL = 'hub:tema:farger', F2NYCKEL = 'hub:tema:farger2';
  var TEMAN = [
    { id: 'mork', namn: 'Mörk' },
    { id: 'grafit', namn: 'Grafit' },
    { id: 'skiffer', namn: 'Skiffer' },
    { id: 'ljus', namn: 'Ljus' },
    { id: 'dyn', namn: 'Dynamisk' },
    { id: 'dyn2', namn: 'Dynamisk 2.0+' },
    { id: 'jessi', namn: 'Jessis tema' },
    { id: 'jessi2', namn: 'Jessis tema+' }
  ];
  var STD = ['#3CC8B4', '#6AA6FF', '#B06AFF', '#F5B83D'];
  var STD2 = ['#00E5FF', '#2F6BFF', '#9B3DFF', '#FF2E93', '#FF8A1F'];   // samma i launchern (data/Dyn2.kt)
  var JESSI = ['#8B5CF6', '#C77DFF', '#E08AC8', '#6D5AE6']; // violett, orkidé, rosa, indigo
  var BYTE_MS = 9000;
  var rot = document.documentElement;
  // Färgerna står still i Androidappen: övergången räknade om hela sidans utseende i varje bildruta
  var lugn = window.HubAppen ? { matches: true } : window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  function las(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function spara(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* privat läge */ } }
  function hex(v) { return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v); }

  function tema() { var t = las(NYCKEL); return TEMAN.some(function (x) { return x.id === t; }) ? t : 'mork'; }
  function farger() {
    var f; try { f = JSON.parse(las(FNYCKEL) || 'null'); } catch (e) { f = null; }
    f = Array.isArray(f) ? f.filter(hex).slice(0, 4) : [];
    return f.length >= 2 ? f : STD.slice();
  }

  /** De fem i Dynamisk 2.0+: alltid fem, en trasig färg ersätts av standardens. */
  function farger2() {
    var f; try { f = JSON.parse(las(F2NYCKEL) || 'null'); } catch (e) { f = null; }
    return STD2.map(function (std, i) { return Array.isArray(f) && hex(f[i]) ? f[i].toUpperCase() : std; });
  }

  /* ---------- Stilmall som inte kom fram hämtas igen ---------- */
  // Utan den står sidan helt utan utseende tills man laddar om (hände 2026-12-26). Den trasiga tas bort först när en ny är på plats.
  var VANTA = [300, 1500, 4000, 10000];
  function tomMall(l) { try { return !l.sheet || !l.sheet.cssRules.length; } catch (e) { return true; } }
  function hamtaMall(l, varv) {
    setTimeout(function () {
      var ny = l.cloneNode(), u = new URL(l.href);
      u.searchParams.set('om', varv + 1);
      ny.href = u.href;
      ny.onload = ny.onerror = function () {
        if (!tomMall(ny)) { l.remove(); return; }
        ny.remove();
        if (varv + 1 < VANTA.length) hamtaMall(l, varv + 1);
        else window.addEventListener('online', function () { hamtaMall(l, 0); }, { once: true });
      };
      l.after(ny);
    }, VANTA[varv]);
  }
  // Skript väntar på stilmallarna före dem i <head>, så här är de redan hämtade eller misslyckade.
  document.querySelectorAll('link[rel="stylesheet"]').forEach(function (l) {
    if (new URL(l.href).origin === location.origin && tomMall(l)) hamtaMall(l, 0);
  });

  /* Nya kort (kortny.css, Niklas 2026-12-30): ett nytt utseende på korten i Skiffer och Jessis tema+. Går att stänga av bland temana, då är de gamla korten kvar.
   * data-kort på html styr. GK Admin har en egen kortny.css med samma utseende (Niklas 2026-12-31: temat ska fungera över alla avdelningar). */
  var KORT = 'hub:tema:kort', KORTTEMAN = ['skiffer', 'jessi2', 'dyn2'];
  function kortPa() { return las(KORT) !== '0'; }
  function satsKort(t) {
    var ny = kortPa() && KORTTEMAN.indexOf(t) >= 0 && (t !== 'dyn2' || iHubben);
    if (rot.hasAttribute('data-kort') === ny) return;
    rot.toggleAttribute('data-kort', ny);
    if (window.HubKort) HubKort.omrita();   // raderna är olika höga
  }

  /* Dynamisk 2.0+: filerna hämtas först när temat används. Bara på hubbens egna sidor, inte i GK Admin som lånar tema.js. */
  function satsDyn2(t) {
    var pa = t === 'dyn2' && iHubben;
    rot.toggleAttribute('data-dyn2', pa);
    if (!pa) { if (window.HubDyn2) HubDyn2.av(); return; }
    if (!document.getElementById('dyn2-mall')) {
      var l = document.createElement('link'), s = document.createElement('script'), v = new URL(bas).search;
      l.id = 'dyn2-mall'; l.rel = 'stylesheet'; l.setAttribute('blocking', 'render'); l.href = new URL('dyn2.css', bas).href + v;
      s.src = new URL('dyn2.js', bas).href + v;
      var b = document.createElement('script'); b.src = new URL('loggaboll.js', bas).href + v;   // S:et i loggan medan sidan jobbar
      document.head.append(l, s, b);
    }
    if (window.HubDyn2) HubDyn2.pa();
  }

  /* Typsnitt och rubriker (Niklas 2027-01-01): varje tema minns sitt eget val på varje enhet, i samma form som i launchern (data/Typsnitt.kt):
   * "skiffer:manrope:TUNNA,grafit::". Utan val är allt som förut, utom i Skiffer som har tunna rubriker. typsnitt-<id>.css byter ut vad Inter och
   * Barlow Condensed betyder och måste ligga sist av stilmallarna. Tjockleken på rubrikerna står i stapel.css, som även GK Admin laddar. */
  var TYP = 'hub:tema:typ', bas = document.currentScript ? document.currentScript.src : location.href;
  var iHubben = new URL('.', bas).href === new URL('.', location.href).href;
  var TYPSNITT = [['', 'Nuvarande'], ['inter', 'Inter'], ['manrope', 'Manrope'], ['nunito', 'Nunito']];
  var RUBRIKER = [['VANLIGA', 'Vanliga'], ['TUNNA', 'Tunna'], ['EXTRA', 'Extra tunna']];
  function finns(lista, id) { return lista.some(function (x) { return x[0] === id; }); }
  function typval(t) {
    var rad = (las(TYP) || '').split(',').map(function (r) { return r.split(':'); }).filter(function (r) { return r[0] === t; })[0] || [];
    return { typ: finns(TYPSNITT, rad[1]) ? rad[1] : '', rub: finns(RUBRIKER, rad[2]) ? rad[2] : t === 'skiffer' ? 'TUNNA' : 'VANLIGA' };
  }
  function valjTyp(typ, rub) {
    var t = tema(), v = typval(t), kvar = (las(TYP) || '').split(',').filter(function (r) { return r && r.split(':')[0] !== t; });
    kvar.push([t, typ == null ? v.typ : typ, rub || v.rub].join(':'));
    spara(TYP, kvar.join(','));
    satsTyp(t); markera(t);
  }
  function satsTyp(t) {
    var v = typval(t), l = document.getElementById('typsnitt'), fore = (rot.dataset.typsnitt || '') + (rot.dataset.rubriker || '');
    if (v.typ) rot.dataset.typsnitt = v.typ; else delete rot.dataset.typsnitt;
    if (v.rub !== 'VANLIGA') rot.dataset.rubriker = v.rub; else delete rot.dataset.rubriker;
    if (!v.typ) { if (l) l.remove(); } else if (!l || l.dataset.typ !== v.typ) {
      if (l) l.remove();
      l = document.createElement('link'); l.id = 'typsnitt'; l.rel = 'stylesheet'; l.dataset.typ = v.typ;
      var u = new URL('typsnitt-' + v.typ + '.css', bas); u.search = new URL(bas).search; l.href = u.href;
      document.head.appendChild(l);
    }
    if (fore === (rot.dataset.typsnitt || '') + (rot.dataset.rubriker || '') || !window.HubKort) return;
    HubKort.omrita();   // raderna kan brytas annorlunda
    if (document.fonts) setTimeout(function () { document.fonts.ready.then(function () { HubKort.omrita(); }); }, 300);
  }
  // Stilmallarna efter tema.js i <head> har egna @font-face, och den sista gäller.
  document.addEventListener('DOMContentLoaded', function () { var l = document.getElementById('typsnitt'); if (l && l !== document.head.lastElementChild) document.head.appendChild(l); });

  /* Flikbytet med ljus (flikbyte.js, Niklas 2026-12-31): hör till samma teman och går att stänga av på varje enhet. data-byt på html släpper fram svepen i appen. */
  var BYTE = 'hub:tema:flikbyte';
  function bytePa() { return las(BYTE) !== '0'; }
  function flikbyte() { return bytePa() && KORTTEMAN.indexOf(tema()) >= 0 && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }

  function jessis(t) { return t === 'jessi' || t === 'jessi2'; }
  function rorlig(t) { return t === 'dyn' || t === 'dyn2' || jessis(t); }
  /* Linjen finns överallt: hubben, GK Admin och Savidden-appen (Niklas 2026-12-30). Jessis tema har den bara i hubben på webben, som förut. I appen går den att stänga av på varje enhet med Rörligt ljus bland temana. */
  var iAppen = !!window.HubAppen, LJUS = 'hub:tema:ljus', LJUSTEMAN = ['jessi2', 'grafit', 'skiffer', 'dyn2'];
  var stilla = !iAppen ? lugn : window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  function ljusPa() { return las(LJUS) !== '0'; }
  function glimrar(t) {
    if (t === 'dyn2') return false;   // har egna kanter runt alla kort, dyn2.js
    if (t === 'jessi') return !iAppen && !rot.dataset.ljusKort;   // data-ljus-kort = GK Admin
    return LJUSTEMAN.indexOf(t) >= 0 && (!iAppen || ljusPa());
  }

  /* ---------- Dynamisk och Jessis tema: byt färgpar med jämna mellanrum, CSS gör övergången (@property --dA/--dB/--dC) ---------- */
  var tick = null, steg = 0;
  /** Färgerna ärvs inte (se styles.css), så pricken i temaknappen får dem för sig. */
  function satsFarger() {
    var f = jessis(tema()) ? JESSI : tema() === 'dyn2' ? farger2() : farger(), n = f.length;
    [rot, document.querySelector('.tema-knapp-prov')].forEach(function (e) {
      if (e) ['--dA', '--dB', '--dC'].forEach(function (p, i) { e.style.setProperty(p, f[(steg + i) % n]); });
    });
  }
  function startaDyn() {
    stoppaDyn();
    steg = 0; satsFarger();
    if (lugn.matches || rot.hasAttribute('data-dyn2')) return; // dyn2.js sköter bytena själv. Reducerad rörelse: färgerna står still
    tick = setInterval(function () { if (document.hidden) return; steg++; satsFarger(); }, BYTE_MS);
  }
  /* Jessis tema: färglinje och blänk på ett kort i taget (Niklas 2026-12-25), slumpat bland dem som syns, helst ett som inte
   * har lyst på länge. Grafit har samma linje, tunn och silvergrå utan blänk (2026-12-28), och Skiffer har den i isblått och vitt. Den ligger bara i det kortet och bara medan ljuset går, så att inget ritas om i pausen. */
  var glimT = null, glimTick = null, GLIM_FORST = 9000, GLIM_VAR = 63000; // ungefär en gång i minuten
  var GLIM_MS = 6200; // lite längre än den längsta rörelsen i styles.css
  var glimKort = null, glimSenast = new WeakMap(), glimVarv = 0;
  var glimLjus = null;
  function slack() {
    clearTimeout(glimT);
    if (glimLjus) glimLjus.remove();
    glimKort = glimLjus = null;
  }
  /** Linjen: ramen (i) är ett smalt fönster mot en stor skiva (b) som vrids ett varv bakom den. Bara transform och opacity rör sig, så grafikkretsen
     sköter det och kortet ritas inte om. i.sken = det svaga skenet innanför i Skiffer och Jessis tema+, u = blänket i båda Jessis teman. Färgerna står i stapel.css,
     som även GK Admin laddar. */
  function tand(k) {
    var d = Math.ceil(Math.hypot(k.offsetWidth, k.offsetHeight)), h = el('div', 'kort-ljus'), t = tema();
    if (d > 2200 || iAppen && d > 1400) return;   // för stor yta för att vrida
    (t === 'grafit' || t === 'jessi' || iAppen ? ['linje'] : ['sken', 'linje']).forEach(function (cls) {
      var i = el('i', cls), b = el('b');
      b.style.width = b.style.height = d + 'px'; b.style.margin = -d / 2 + 'px';
      i.appendChild(b); h.appendChild(i);
    });
    if (jessis(t)) h.appendChild(el('u'));
    h._utanHojd = true; h.setAttribute('aria-hidden', 'true');   // kortens höjd ändras inte, se kort.js
    h.style.position = 'absolute'; h.style.visibility = 'hidden';
    k.appendChild(glimLjus = h);
    if (getComputedStyle(h).zIndex !== '3') { h.remove(); glimLjus = null; return; }   // en äldre sparad stilmall
    h.style.visibility = '';
  }
  /** Minst 60 % av kortet syns, det ligger framme i sin stapel och inget annat (meny, ruta) ligger över mitten. */
  function kortSyns(k) {
    var r = k.getBoundingClientRect(), yta = r.width * r.height;
    if (!yta || k.closest('[inert]') || getComputedStyle(k).visibility === 'hidden') return false;
    var v = Math.max(0, r.left), h = Math.min(innerWidth, r.right), u = Math.max(0, r.top), n = Math.min(innerHeight, r.bottom);
    if (h <= v || n <= u || (h - v) * (n - u) < yta * .6) return false;
    return k.contains(document.elementFromPoint((v + h) / 2, (u + n) / 2));
  }
  function valjKort() {
    var syns = [].filter.call(document.querySelectorAll(rot.dataset.ljusKort || '.kort'), kortSyns);
    syns.sort(function (a, b) { return (glimSenast.get(a) || 0) - (glimSenast.get(b) || 0); });
    return syns[Math.floor(Math.random() * Math.ceil(syns.length / 2))] || null;
  }
  function glimma(om) {
    slack();
    glimT = setTimeout(function () {
      glimKort = valjKort();
      if (!glimKort) return;
      glimSenast.set(glimKort, ++glimVarv);
      tand(glimKort);
      glimT = setTimeout(slack, GLIM_MS);
    }, om);
  }
  function stoppaGlim() { clearInterval(glimTick); glimTick = null; slack(); }
  function startaGlim() {
    stoppaGlim();
    if (stilla.matches) return;
    glimma(GLIM_FORST);
    glimTick = setInterval(function () { if (!document.hidden) glimma(0); }, GLIM_VAR);
  }
  function stoppaDyn() {
    if (tick) clearInterval(tick); tick = null;
    ['--dA', '--dB', '--dC'].forEach(function (p) { rot.style.removeProperty(p); });
  }

  function anvand(t) {
    rot.setAttribute('data-tema', jessis(t) ? 'jessi' : t === 'dyn2' ? 'dyn' : t);
    rot.toggleAttribute('data-ny', t === 'jessi2');
    satsKort(t); satsTyp(t);
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', t === 'ljus' ? '#f2f3f5' : jessis(t) ? '#1a1029' : t === 'grafit' ? '#2f3032' : t === 'skiffer' ? '#18212a' : t === 'dyn2' ? '#05050c' : '#0f0f0f');
    satsDyn2(t);
    if (rorlig(t)) startaDyn(); else stoppaDyn();
    if (glimrar(t)) startaGlim(); else stoppaGlim();
    markera(t);
  }
  function markera(t) {
    document.querySelectorAll('[data-tema-val]').forEach(function (b) {
      var p = b.getAttribute('data-tema-val') === t;
      b.classList.toggle('aktiv', p); b.setAttribute('aria-checked', String(p));
    });
    document.querySelectorAll('.tema-ljus-val').forEach(function (e) { e.hidden = LJUSTEMAN.indexOf(t) < 0; });
    document.querySelectorAll('.tema-kort-val').forEach(function (e) {
      e.hidden = KORTTEMAN.indexOf(t) < 0;
      e.setAttribute('aria-checked', String(kortPa())); e.lastChild.textContent = kortPa() ? 'På' : 'Av';
    });
    rot.toggleAttribute('data-byt', flikbyte());
    document.querySelectorAll('.tema-byte-val').forEach(function (e) {
      e.hidden = KORTTEMAN.indexOf(t) < 0;
      e.setAttribute('aria-checked', String(bytePa())); e.lastChild.textContent = bytePa() ? 'På' : 'Av';
    });
    var tv = typval(t);
    document.querySelectorAll('[data-typval]').forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.typval === tv.typ)); });
    document.querySelectorAll('[data-rubval]').forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.rubval === tv.rub)); });
    document.querySelectorAll('.tema-farger').forEach(function (e) { e.hidden = e.dataset.for !== t; });
    document.querySelectorAll('.tema-knapp-namn').forEach(function (e) {
      e.textContent = TEMAN.filter(function (x) { return x.id === t; })[0].namn;
    });
  }
  function valj(t) { spara(NYCKEL, t); anvand(t); if (DELADE.indexOf(t) >= 0) vald(t); }

  /* ---------- Kontot: samma tema på alla personens enheter (backend/Tema.js) ----------
   * Bara teman som launchern också har. Ett val sparas som väntande och skickas när en sida som når hubben är öppen, även när det gjordes
   * i GK Admin eller utan nät. hub:tema:konto = "vem:nummer" för det senaste bytet som webbläsaren har tagit emot, hub:tema:egen = 1 när den står utanför. */
  var DELADE = ['grafit', 'skiffer', 'jessi', 'jessi2', 'dyn2'], VANTAR = 'hub:tema:vantar', KONTO = 'hub:tema:konto', EGEN = 'hub:tema:egen', DYGN = 86400000;
  var api = null, skickar = false;
  function foljer() { return las(EGEN) !== '1'; }
  function forhandsvisning() { return rot.classList.contains('appvy'); }
  function glomVantar() { try { localStorage.removeItem(VANTAR); } catch (e) { /* privat läge */ } }
  /** Valet som inte är skickat än. Ett gammalt räknas inte: då kan ett nyare val finnas på en annan enhet. */
  function vantar() {
    var v; try { v = JSON.parse(las(VANTAR)); } catch (e) { v = null; }
    return v && DELADE.indexOf(v.t) >= 0 && Date.now() - v.tid < DYGN ? v.t : null;
  }
  function vald(t) {
    if (!foljer() || forhandsvisning()) return;
    spara(VANTAR, JSON.stringify({ t: t, tid: Date.now() }));
    skicka();
  }
  function skicka() {
    var t = vantar();
    if (!api || !t || skickar) return;
    skickar = true;
    var bad = { gor: 'satt', tema: t }, f = t === 'dyn2' ? farger2().join() : '';
    if (f) bad.farger = farger2();   // de fem färgerna följer med temat
    api('hubbTema', bad).then(function (val) {
      skickar = false;
      if (vantar() !== t || f && f !== farger2().join()) { skicka(); return; }   // ett nytt val under tiden
      glomVantar();
      ta(val);
    }).catch(function (e) { skickar = false; console.warn(e); });   // nästa synk försöker igen
  }
  /** Personens val enligt hubben. Varje byte tas emot en gång, sedan gäller det som väljs här. */
  function ta(val) {
    if (!val || !val.n) return;
    var nr = val.vem + ':' + val.n;
    var har = (las(KONTO) || '').split(':');
    if (har[0] === val.vem && Number(har[1]) >= val.n) return;   // redan taget, eller ett svar som var på väg när ett nyare val gjordes
    spara(KONTO, nr);
    var nyaF = Array.isArray(val.f) && val.f.length === 5 && val.f.every(hex) && val.f.join().toUpperCase() !== farger2().join();
    if (nyaF) { spara(F2NYCKEL, JSON.stringify(val.f)); visaFarger2(); }
    if (DELADE.indexOf(val.t) >= 0 && (val.t !== tema() || nyaF && val.t === 'dyn2')) { spara(NYCKEL, val.t); anvand(val.t); }
  }
  /** Ur svaren från me och sync. En äldre backend skickar inget tema. */
  function kolla(val) {
    if (!val || !foljer() || forhandsvisning()) return;
    if (vantar()) skicka(); else ta(val);
  }
  function satFoljer(pa) {
    spara(EGEN, pa ? '0' : '1');
    glomVantar();
    if (pa) {
      spara(KONTO, '');
      if (api) api('hubbTema').then(kolla).catch(function (e) { console.warn(e); });
    }
    markeraFolj();
  }
  function markeraFolj() {
    document.querySelectorAll('.tema-folj:not(.tema-ljus-val, .tema-kort-val, .tema-byte-val)').forEach(function (b) {
      b.setAttribute('aria-checked', String(foljer()));
      b.lastChild.textContent = foljer() ? 'På' : 'Av';
    });
  }

  anvand(tema());

  /* ---------- Väljaren (samma byggsten i toppmenyn och i svepmenyn) ---------- */
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  function typrad(namn, lista, falt, valt) {
    var d = el('div', 'tema-typ'), rad = el('div', 'tema-typ-rad');
    rad.setAttribute('role', 'radiogroup'); rad.setAttribute('aria-label', namn);
    lista.forEach(function (x) {
      var b = el('button', 'tema-typ-knapp', x[1]);
      b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset[falt] = x[0];
      b.addEventListener('click', function (e) { e.stopPropagation(); valt(x[0]); });
      rad.appendChild(b);
    });
    d.append(el('span', 'tema-typ-rub', namn), rad);
    return d;
  }

  /** Färgerna i Dynamisk (fyra) och Dynamisk 2.0+ (fem): rutor man klickar på för att välja färg. */
  function fargrad(id, namn, std, nu, nyckel) {
    var fb = el('div', 'tema-farger'), rad = el('div', 'tema-farger-rad'), klocka;
    fb.dataset.for = id;
    function satt(alla) {
      spara(nyckel, JSON.stringify(alla));
      document.querySelectorAll('.tema-farger[data-for="' + id + '"]').forEach(function (r) { r.querySelectorAll('input').forEach(function (x, j) { x.value = alla[j].toLowerCase(); }); });
      if (tema() !== id) return;
      satsFarger();
      if (id !== 'dyn2') return;
      if (window.HubDyn2) HubDyn2.farger();
      clearTimeout(klocka); klocka = setTimeout(function () { vald('dyn2'); }, 900);   // inte ett anrop per steg i färgväljaren
    }
    nu().concat(std).slice(0, std.length).forEach(function (f, i) {
      var lab = el('label', 'tema-farg'), inp = el('input');
      inp.type = 'color'; inp.value = f.toLowerCase(); inp.setAttribute('aria-label', 'Färg ' + (i + 1));
      inp.addEventListener('click', function (e) { e.stopPropagation(); });
      inp.addEventListener('input', function () { satt(Array.prototype.map.call(rad.querySelectorAll('input'), function (x) { return x.value; })); });
      lab.appendChild(inp); rad.appendChild(lab);
    });
    var aterst = el('button', 'tema-aterst', 'Standard');
    aterst.type = 'button';
    aterst.addEventListener('click', function (e) { e.stopPropagation(); satt(std.slice()); });
    rad.appendChild(aterst);
    fb.append(el('span', 'tema-farger-rub', namn), rad);
    return fb;
  }
  function visaFarger2() {
    var f = farger2();
    document.querySelectorAll('.tema-farger[data-for="dyn2"]').forEach(function (r) { r.querySelectorAll('input').forEach(function (x, j) { x.value = f[j].toLowerCase(); }); });
  }

  function valjare(radKlass) {
    var box = el('div', 'tema-val');
    box.setAttribute('role', 'radiogroup'); box.setAttribute('aria-label', 'Tema');
    TEMAN.forEach(function (x) {
      var b = el('button', radKlass + ' tema-' + x.id);
      b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('data-tema-val', x.id);
      b.appendChild(el('span', 'tema-prov'));
      b.appendChild(el('span', 'tema-namn', x.namn));
      b.addEventListener('click', function (e) { e.stopPropagation(); valj(x.id); });
      box.appendChild(b);
    });
    var folj = el('button', radKlass + ' tema-folj');
    folj.type = 'button'; folj.setAttribute('role', 'switch'); folj.setAttribute('aria-checked', String(foljer()));
    folj.title = 'Grafit, Skiffer, Jessis teman och Dynamisk 2.0+ byts på alla dina enheter. Stäng av för att välja tema bara här.';
    folj.append(el('span', '', 'Samma på mina enheter'), el('span', 'tema-folj-lage', foljer() ? 'På' : 'Av'));
    folj.addEventListener('click', function (e) { e.stopPropagation(); satFoljer(!foljer()); });
    box.appendChild(fargrad('dyn', 'Färger', STD, farger, FNYCKEL));
    box.appendChild(fargrad('dyn2', 'Fem färger som byts av sig själva', STD2, farger2, F2NYCKEL));
    box.appendChild(typrad('Typsnitt i temat', TYPSNITT, 'typval', function (id) { valjTyp(id, null); }));
    box.appendChild(typrad('Rubriker i temat', RUBRIKER, 'rubval', function (id) { valjTyp(null, id); }));
    var nk = el('button', radKlass + ' tema-folj tema-kort-val');
    nk.type = 'button'; nk.setAttribute('role', 'switch'); nk.title = 'Stäng av för att ha kvar de gamla korten i det här temat. Gäller bara den här enheten.';
    nk.append(el('span', '', 'Nya kort'), el('span', 'tema-folj-lage'));
    nk.addEventListener('click', function (e) { e.stopPropagation(); spara(KORT, kortPa() ? '0' : '1'); satsKort(tema()); markera(tema()); });
    box.appendChild(nk);
    if (window.HubFlikbyte) {   // bara hubben har flikbytet, inte Ekonomi och GK Admin
      var by = el('button', radKlass + ' tema-folj tema-byte-val');
      by.type = 'button'; by.setAttribute('role', 'switch'); by.title = 'En ljuslinje när man byter flik. Gäller bara den här enheten.';
      by.append(el('span', '', 'Ljus vid flikbyte'), el('span', 'tema-folj-lage'));
      by.addEventListener('click', function (e) { e.stopPropagation(); spara(BYTE, bytePa() ? '0' : '1'); markera(tema()); });
      box.appendChild(by);
    }
    if (iAppen) {
      var lj = el('button', radKlass + ' tema-folj tema-ljus-val'), satt = function () { lj.setAttribute('aria-checked', String(ljusPa())); lj.lastChild.textContent = ljusPa() ? 'På' : 'Av'; };
      lj.type = 'button'; lj.setAttribute('role', 'switch');
      lj.append(el('span', '', 'Rörligt ljus'), el('span', 'tema-folj-lage')); satt();
      lj.addEventListener('click', function (e) { e.stopPropagation(); spara(LJUS, ljusPa() ? '0' : '1'); satt(); if (glimrar(tema())) startaGlim(); else stoppaGlim(); if (window.HubDyn2 && tema() === 'dyn2') HubDyn2.pa(); });
      box.appendChild(lj);
    }
    box.appendChild(folj);
    return box;
  }

  function toppmeny() {
    var avd = document.querySelector('.menyrad .avdgrupp');
    if (!avd || document.querySelector('.temagrupp')) return;
    var g = el('div', 'avdgrupp temagrupp');
    var knapp = el('button', 'mv avd tema-knapp');
    knapp.type = 'button'; knapp.setAttribute('aria-haspopup', 'true'); knapp.setAttribute('aria-expanded', 'false');
    knapp.title = 'Byt tema';
    knapp.appendChild(el('span', 'tema-prov tema-knapp-prov'));
    knapp.appendChild(el('span', 'tema-knapp-namn'));
    var ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
    s.setAttribute('class', 'pil'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', 'm6 9 6 6 6-6');
    s.appendChild(p); knapp.appendChild(s);
    var rull = el('div', 'rull tema-rull');
    rull.appendChild(valjare('rv'));
    rull.addEventListener('click', function (e) { e.stopPropagation(); });
    g.append(knapp, rull);
    // Bakom prickarna (Niklas 2026-12-25). Sidor utan #dolda har väljaren bredvid Avdelning.
    var dolda = document.getElementById('dolda');
    if (dolda) dolda.prepend(g); else avd.after(g);
    if (rorlig(tema())) satsFarger();
    function satt(ut) { g.classList.toggle('oppen', ut); knapp.setAttribute('aria-expanded', String(ut)); }
    knapp.addEventListener('click', function (e) { e.stopPropagation(); avd.classList.remove('oppen'); satt(!g.classList.contains('oppen')); });
    document.addEventListener('click', function (e) { if (!g.contains(e.target)) satt(false); }, true);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') satt(false); });
    markera(tema());
  }

  if (lugn.addEventListener) lugn.addEventListener('change', function () { if (rorlig(tema())) startaDyn(); if (glimrar(tema())) startaGlim(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', toppmeny); else toppmeny();
  // Andra flikar/fönster byter med
  window.addEventListener('storage', function (e) { if (e.key === NYCKEL || e.key === FNYCKEL || e.key === F2NYCKEL || e.key === KORT || e.key === TYP) anvand(tema()); else if (e.key === EGEN) markeraFolj(); else if (e.key === VANTAR && e.newValue) skicka(); });

  window.HubTema = {
    tema: tema,
    valj: valj,
    /* Sidorna som når hubben: fn = sidans api, sedan temat ur me och sync */
    start: function (fn) { if (!forhandsvisning()) { api = fn; skicka(); } },
    kolla: kolla,
    flikbyte: flikbyte,
    farger2: farger2,
    /* Får det röra sig? Datorns inställning, och i appen Rörligt ljus bland temana */
    ror: function () { return !stilla.matches && (!iAppen || ljusPa()); },
    /* Kransen runt ikonen i de nya korten: e = något i kortet, andel 0–1 */
    krans: function (e, andel) {
      var k = e && e.closest('.kort');
      if (!k || !isFinite(andel)) return;
      k.dataset.krans = '1'; k.style.setProperty('--krans', Math.max(.04, Math.min(1, andel)));
    },
    /* Svepmenyn: rubrik + väljare */
    svepDel: function () {
      var d = el('div', 'svep-tema');
      d.appendChild(el('div', 'svep-rub', 'Tema'));
      d.appendChild(valjare('svep-tema-knapp'));
      setTimeout(function () { markera(tema()); }, 0);
      return d;
    }
  };
})();
