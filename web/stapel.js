/* Savidden Hub – korten i en stapel (Niklas 2026-12-25): sorterna och rörelserna är desamma som i GK Launcher
 * (gk-launcher: ui/RundStapel.kt, TrumStapel.kt, KortStapel.kt, KarusellStapel.kt, RadStapel.kt).
 * Här finns bara stapelns ram och rörelse. Vilka kort som hör ihop, platsen och storleken sköter kort.js.
 *
 * Ramen: div.stapel > div.stapel-scen (korten) + div.stapel-rad (pilar och kortens namn, Niklas 2026-12-25) + fyra hörn.
 * Alla sorter utom namnrader går runt utan slut. Pekskärm: svep i sidled. Mus: pilar, namn, mushjulet över raden, styrplatta i sidled. */
(function () {
  'use strict';

  var KANT = 14;        // så mycket av korten under som sticker fram
  var RAD = 42;         // raden med pilar och namn ovanför kortet, med luften under
  var UNDER = 2;        // så många kort syns under det översta i kortleken
  var UT_LEK = 1.02, UT_RING = 0.44;
  var lugn = matchMedia('(prefers-reduced-motion: reduce)');

  function ruta(x, y, b, h) { return '<rect x="' + x + '" y="' + y + '" width="' + b + '" height="' + h + '" rx="2.5"/>'; }
  var TYPER = [
    { id: 'svep', namn: 'Svep i sidled', kort: 'Svep', text: 'Ett kort i taget, svep åt sidan för nästa', ikon: ruta(5.5, 4, 13, 16) + '<path d="M2 7.5v9M22 7.5v9"/>' },
    { id: 'rader', namn: 'Namnrader', kort: 'Namnrader', text: 'Tryck på ett namn för att öppna, flera kan vara öppna', ikon: '<path d="M3 4h18M3 20h18"/>' + ruta(3, 7.5, 18, 9) },
    { id: 'trumma', namn: 'Trumma', kort: 'Trumma', text: 'Korten rullar runt en trumma', ikon: ruta(3, 7.5, 18, 9) + '<path d="M5 4.5h14M5 19.5h14M8 2h8M8 22h8"/>' },
    { id: 'kortlek', namn: 'Kortlek', kort: 'Kortlek', text: 'Korten ligger omlott, svep stoppar det översta längst bak', ikon: ruta(2, 4, 13, 16) + '<path d="M18.5 6v12M22 8v8"/>' },
    { id: 'karusell', namn: 'Karusell', kort: 'Karusell', text: 'Kortet i mitten ligger överst, svep för att rotera dem runt', ikon: ruta(6.5, 4, 11, 16) + '<path d="M4 6.5v11M1.5 8.5v7M20 6.5v11M22.5 8.5v7"/>' }
  ];
  function typ(id) { return TYPER.filter(function (t) { return t.id === id; })[0] || TYPER[0]; }
  function ikon(id) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + typ(id).ikon + '</svg>';
  }

  function mod(a, n) { return ((a % n) + n) % n; }
  function mellan(x, a, b) { return Math.max(a, Math.min(b, x)); }
  /** Avstånd från det synliga läget, kortaste vägen runt. Positivt = till höger eller under. */
  function avstand(i, pos, n) { return mod(i - pos + n / 2, n) - n / 2; }

  /* ---------- Kortens lägen. Samma formler som i launchern. null = helt dolt ---------- */
  function sidor(n) { return n >= 5 ? 2 : 1; }
  function kanter(t, n) {
    if (t === 'kortlek') return [0, KANT * Math.min(n - 1, UNDER)];
    if (t === 'karusell') return [n < 3 ? 0 : KANT * sidor(n), KANT * sidor(n)];
    return [0, 0];
  }
  var LAGE = {
    svep: function (i, r) {
      var a = avstand(i, r.pos, r.n);
      if (Math.abs(a) >= 1) return null;
      return { z: 1, tf: 'translateX(' + (a * (r.b + 16)).toFixed(2) + 'px)', alfa: 1 };
    },
    trumma: function (i, r) {
      var a = avstand(i, r.pos, r.n);
      if (Math.abs(a) >= 1) return null;
      var v = a * Math.PI / 2, djup = 1 - Math.cos(v);
      return { z: Math.abs(a) < 0.5 ? 2 : 1, alfa: mellan(1 - 0.85 * djup * djup, 0, 1),
        tf: Math.abs(a) < 0.0005 ? '' : 'perspective(1100px) translateY(' + (Math.sin(v) * r.h / 2).toFixed(2) + 'px) rotateX(' + (-a * 90).toFixed(2) + 'deg) scale(' + (1 / (1 + 0.35 * djup)).toFixed(4) + ')' };
    },
    kortlek: function (i, r) {
      var n = r.n, under = Math.min(n - 1, UNDER), d = mod(i - r.pos, n);
      function kort(z, djup, svang) {
        return { z: z, alfa: 1 - 0.25 * djup, fast: '100% 50%',
          tf: 'translateX(' + (KANT * djup + svang * UT_LEK * r.b).toFixed(2) + 'px) rotate(' + (svang * 7).toFixed(2) + 'deg) scale(' + (1 - 0.05 * djup).toFixed(4) + ')' };
      }
      if (d <= n - 1) return d >= under + 1 ? null : kort(n - d, Math.min(d, under), 0);
      // På väg ut från toppen: det sjunker i leken först när det är helt ute
      var u = n - d, djup = Math.min((n - 1) * mellan((u - 0.5) * 2, 0, 1), under);
      return kort(u < 0.5 ? n + 1 : 0, djup, Math.sin(Math.PI * u) * (r.pos >= r.vila ? -1 : 1));
    },
    karusell: function (i, r) {
      var n = r.n, av = avstand(i, r.pos, n), a = Math.abs(av), syns = sidor(n);
      if (a >= syns + 1) return null;
      var djup = Math.min(a, 2), vila = 1 - 0.05 * djup;
      // Baksidan av ringen går bakom mitten, så att kortet kan byta sida utan att det syns
      var ut = a <= syns ? a : syns * mellan((n / 2 - a) / (n / 2 - syns), 0, 1);
      var kanten = KANT * ut + (1 - vila) * r.b / 2 * Math.min(ut, 1), sida = av < 0 ? -1 : 1;
      var svang = a < 1 ? Math.sin(Math.PI * a) : 0;
      return { z: 10 - a, alfa: 1 - 0.25 * djup,
        tf: 'translateX(' + ((n === 2 ? kanten : sida * kanten) + sida * svang * UT_RING * r.b).toFixed(2) + 'px) scale(' + (vila - 0.09 * svang).toFixed(4) + ')' };
    }
  };
  // Så långt (i kortbredder) man drar för ett steg, så att kortet följer fingret, och hur långt som räcker för att byta
  var STEG = { svep: 1, trumma: 0.8, kortlek: Math.PI * UT_LEK, karusell: Math.PI * UT_RING };
  var RACKER = { svep: 0.2, trumma: 0.2, kortlek: 0.06, karusell: 0.1 };

  /* ---------- Mushjulet över en rad med namn (Niklas 2026-12-26) ---------- */
  var sidrull = 0; // när sidan senast skrollades med hjulet
  window.addEventListener('wheel', function (e) { if (!e.defaultPrevented) sidrull = Date.now(); }, { passive: true });
  /** Ner = steg(1), upp = steg(-1), ett steg per hack. Används för staplarnas namnrad och enhetsvalet i Fjärrhjälp.
   *  Gäller bara när pekaren har rört sig över raden, så att man inte fastnar när man skrollar förbi (samma som karusell.js). */
  function hjul(rad, steg, kan) {
    var pekat = false, sum = 0, sist = 0, bytte = 0;
    rad.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse' && (e.movementX || e.movementY) && Date.now() - sidrull > 250) pekat = true; });
    rad.addEventListener('pointerleave', function () { pekat = false; });
    rad.addEventListener('wheel', function (e) {
      if (!pekat || e.ctrlKey || !kan()) return;
      e.preventDefault();
      var d = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * (e.deltaMode ? 33 : 1);
      if (e.timeStamp - sist > 200 || d * sum < 0) sum = 0;
      sist = e.timeStamp;
      // Styrplattor skickar många små steg och rullar vidare av sig själva: samla ihop dem och håll takten nere
      if (e.timeStamp - bytte < 160) return;
      sum += d;
      if (Math.abs(sum) < 50) return;
      var at = sum > 0 ? 1 : -1;
      sum = 0; bytte = e.timeStamp;
      steg(at);
    }, { passive: false });
  }

  /* ---------- Ramen ---------- */
  /** cb.nu(id) anropas när ett annat kort har valts. */
  function skapa(id, cb) {
    var el = document.createElement('div');
    el.className = 'stapel';
    el.dataset.id = id;
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', 'Stapel med kort');
    var scen = document.createElement('div'); scen.className = 'stapel-scen';
    var topp = document.createElement('div'); topp.className = 'stapel-rad';
    el.append(topp, scen);
    ['nw', 'ne', 'sw', 'se'].forEach(function (h) {
      var d = document.createElement('i');
      d.className = 'kort-horn h-' + h; d.dataset.horn = h;
      el.appendChild(d);
    });
    var r = { typ: '', ids: [], els: [], n: 0, pos: 0, vila: 0, mal: 0, b: 0, h: 0, raf: 0, sig: '', namnen: [], lista: null };

    function aktuell() { return mod(Math.round(r.mal), r.n); }
    function matt() {
      var k = kanter(r.typ, r.n);
      r.b = Math.max(1, scen.clientWidth - k[0] - k[1]); r.h = scen.clientHeight;
    }
    function rita() {
      if (r.typ === 'rader') return;
      r.els.forEach(function (k, i) {
        var l = LAGE[r.typ](i, r), s = k.style;
        s.visibility = l ? '' : 'hidden';
        if (!l) { s.transform = ''; s.opacity = ''; s.zIndex = 0; return; }
        s.transform = l.tf; s.transformOrigin = l.fast || '';
        s.opacity = l.alfa > 0.999 ? '' : l.alfa.toFixed(3);
        s.zIndex = Math.round(l.z * 10);
      });
    }
    function vilar() {
      var nu = aktuell();
      r.pos = r.mal = r.vila = nu;
      el.classList.remove('ror');
      r.els.forEach(function (k, i) { k.inert = r.typ !== 'rader' && i !== nu; });
      rita();
    }
    function markera() {
      var nu = aktuell();
      r.namnen.forEach(function (p, i) {
        p.classList.toggle('aktiv', i === nu);
        if (i === nu) p.setAttribute('aria-current', 'true'); else p.removeAttribute('aria-current');
      });
      visaNamn(true);
    }
    /** Rullar raden så att namnet på kortet som är framme syns, när alla inte får plats. */
    function visaNamn(mjukt) {
      var l = r.lista, p = r.namnen[aktuell()];
      if (!l || !p || l.scrollWidth <= l.clientWidth) return;
      l.scrollTo({ left: p.offsetLeft - (l.clientWidth - p.offsetWidth) / 2, behavior: mjukt && !lugn.matches ? 'smooth' : 'auto' });
    }
    function stoppa() { cancelAnimationFrame(r.raf); r.raf = 0; }
    /** Glider till läget mal (heltal, får ligga utanför 0..n-1 så att det går runt). */
    function glid(mal) {
      stoppa();
      r.mal = mal;
      markera();
      if (lugn.matches || !el.offsetParent) { vilar(); return; }
      var fran = r.pos, langd = Math.abs(mal - fran);
      if (langd < 0.001) { vilar(); return; }
      matt();
      el.classList.add('ror');
      var tid = (r.typ === 'svep' ? 340 : 480) * Math.min(1.6, Math.max(0.55, Math.sqrt(langd))), t0 = 0;
      // Från stillastående mjukt i båda ändar, efter ett drag bara mjuk inbromsning
      var stilla = Math.abs(fran - Math.round(fran)) < 0.001;
      r.raf = requestAnimationFrame(function steg(t) {
        if (!t0) t0 = t;
        var x = Math.min(1, (t - t0) / tid);
        var e = stilla ? (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2) : 1 - Math.pow(1 - x, 3);
        r.pos = fran + (mal - fran) * e;
        if (x < 1) { rita(); r.raf = requestAnimationFrame(steg); } else { r.raf = 0; vilar(); }
      });
    }
    function byt(mal) { glid(mal); cb.nu(r.ids[aktuell()]); }
    function steg(d) { byt(Math.round(r.mal) + d); }
    function till(i) {
      var bas = Math.round(r.mal), d = avstand(i, bas, r.n);
      // Kortleken bläddrar alltid framåt till ett kort längre ner
      if (r.typ === 'kortlek') d = mod(i - bas, r.n);
      if (d) byt(bas + d);
    }

    /* ---------- Raden ovanför: pil, kortens namn, pil ---------- */
    function byggRad(namn) {
      function pil(d, text, p) {
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'stapel-pil'; b.title = text; b.setAttribute('aria-label', text);
        b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + p + '"/></svg>';
        b.addEventListener('click', function () { steg(d); });
        return b;
      }
      r.namnen = []; r.lista = null;
      if (r.typ === 'rader') { topp.replaceChildren(); return; }
      r.lista = document.createElement('div');
      r.lista.className = 'stapel-namnlista';
      r.namnen = namn.map(function (t, i) {
        var p = document.createElement('button');
        p.type = 'button'; p.className = 'stapel-namn'; p.textContent = t;
        p.addEventListener('click', function () { till(i); });
        r.lista.appendChild(p);
        return p;
      });
      topp.replaceChildren(pil(-1, 'Föregående kort', 'm15 6-6 6 6 6'), r.lista, pil(1, 'Nästa kort', 'm9 6 6 6-6 6'));
    }

    /* ---------- Svep, styrplatta och tryck på kanterna ---------- */
    var drag = null, svepte = 0, rullade = 0;
    function egetSvep(m) {
      if (m.closest('input, select, textarea')) return true;
      for (var x = m; x && x !== el; x = x.parentElement) {
        if (x.scrollWidth > x.clientWidth + 4 && /auto|scroll/.test(getComputedStyle(x).overflowX)) return true;
      }
      return false;
    }
    el.addEventListener('pointerdown', function (e) {
      if (r.typ === 'rader' || r.n < 2 || e.button > 0 || el.classList.contains('ihop')) return;
      if (e.pointerType === 'mouse' || egetSvep(e.target)) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, tag: false, p0: 0, t: 0, fart: 0 };
      // Lyssnar på dokumentet i stället för att fånga pekaren, så att reglage och listor i kortet inte tappar sin
      document.addEventListener('pointermove', flytta);
      document.addEventListener('pointerup', slapp);
      document.addEventListener('pointercancel', slapp);
    });
    function slutaLyssna() {
      drag = null;
      document.removeEventListener('pointermove', flytta);
      document.removeEventListener('pointerup', slapp);
      document.removeEventListener('pointercancel', slapp);
    }
    function flytta(e) {
      if (!drag || e.pointerId !== drag.id) return;
      if (document.body.classList.contains('kort-drar')) { slutaLyssna(); return; }
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.tag) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { slutaLyssna(); return; }
        if (Math.abs(dx) < 9) return;
        drag.tag = true;
        stoppa(); matt();
        drag.p0 = r.pos; drag.x = e.clientX; dx = 0;
        r.vila = Math.round(r.pos);
        el.classList.add('ror');
      }
      var ny = drag.p0 - mellan(dx / (r.b * STEG[r.typ]), -1, 1);
      var dt = Math.max(1, e.timeStamp - drag.t);
      if (drag.t) drag.fart = 0.6 * (ny - r.pos) / dt + 0.4 * drag.fart;
      drag.t = e.timeStamp;
      r.pos = ny;
      rita();
    }
    function slapp(e) {
      if (!drag || e.pointerId !== drag.id) return;
      var d = drag; slutaLyssna();
      if (!d.tag) return;
      svepte = Date.now();
      var gatt = r.pos - d.p0, bas = Math.round(d.p0), at = 0;
      var still = e.timeStamp - d.t > 120;
      if (e.type !== 'pointercancel') {
        if (Math.abs(gatt) > RACKER[r.typ]) at = gatt > 0 ? 1 : -1;
        else if (!still && Math.abs(d.fart) > 0.0006) at = d.fart > 0 ? 1 : -1;
      }
      byt(bas + at);
    }
    el.addEventListener('click', function (e) {
      // Ett svep ska inte räknas som ett tryck på det som råkade ligga under fingret
      if (Date.now() - svepte < 350) { e.stopPropagation(); e.preventDefault(); return; }
      // Korten under är avstängda (inert), så ett tryck på en kant landar på scenen
      if (e.target !== scen || (r.typ !== 'kortlek' && r.typ !== 'karusell')) return;
      var o = r.els[aktuell()].getBoundingClientRect(), nu = aktuell(), hoger = e.clientX - o.right, vanster = o.left - e.clientX;
      var djup = Math.ceil(Math.max(hoger, vanster) / KANT);
      if (djup < 1) return;
      djup = Math.min(djup, r.typ === 'kortlek' ? Math.min(r.n - 1, UNDER) : sidor(r.n));
      till(mod(nu + (hoger > 0 ? djup : -djup), r.n));
    }, true);
    hjul(topp, steg, function () { return r.typ !== 'rader' && r.n > 1; });
    el.addEventListener('wheel', function (e) {
      if (r.typ === 'rader' || r.n < 2) return;
      if (e.defaultPrevented || topp.contains(e.target)) return;
      var v = Math.abs(e.deltaX) > 1.5 * Math.abs(e.deltaY) ? e.deltaX : 0;
      if (!v || egetSvep(e.target)) return;
      e.preventDefault();
      // Styrplattans efterrull ska inte bläddra förbi flera kort
      var ny = e.timeStamp - rullade > 160;
      rullade = e.timeStamp;
      if (ny && !r.raf) steg(v > 0 ? 1 : -1);
    }, { passive: false });
    new ResizeObserver(function () { if (r.typ && r.typ !== 'rader' && !r.raf && !drag) { matt(); rita(); visaNamn(false); } }).observe(scen);

    /** o: { typ, ids, els, namn, nu } */
    function uppdatera(o) {
      var sig = o.typ + '|' + o.ids.join('|'), nu = Math.max(0, o.ids.indexOf(o.nu));
      if (sig !== r.sig) {
        stoppa(); slutaLyssna();
        r.sig = sig; r.typ = o.typ; r.ids = o.ids; r.els = o.els; r.n = o.ids.length;
        el.dataset.typ = o.typ;
        var k = kanter(o.typ, r.n);
        el.style.setProperty('--kv', k[0] + 'px'); el.style.setProperty('--kh', k[1] + 'px');
        o.els.forEach(function (x, i) {
          rensa(x);
          ['left', 'top', 'width', 'height'].forEach(function (p) { x.style[p] = ''; });
          x.style.order = i;
          if (x.parentNode !== scen) scen.appendChild(x);
        });
        r.pos = r.mal = r.vila = nu;
        r.namn = '';
      }
      var namn = o.namn.join('|');
      if (namn !== r.namn) { r.namn = namn; byggRad(o.namn); markera(); }
      if (drag && drag.tag) return;
      if (o.typ !== 'rader' && aktuell() !== nu) { r.mal = nu; stoppa(); r.pos = nu; markera(); }
      if (!r.raf) { matt(); vilar(); }
    }
    return { el: el, uppdatera: uppdatera, scen: scen };
  }
  /** Tar bort allt stapeln har satt på kortet. */
  function rensa(k) {
    ['transform', 'transformOrigin', 'opacity', 'zIndex', 'visibility', 'order', 'bottom'].forEach(function (p) { k.style[p] = ''; });
    k.inert = false;
  }

  window.HubStapel = { TYPER: TYPER, typ: typ, ikon: ikon, skapa: skapa, rensa: rensa, kanter: kanter, hjul: hjul, RAD: RAD };
})();
