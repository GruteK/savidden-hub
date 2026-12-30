/* Ändringsläget för korten i Savidden-appen (Niklas 2026-12-30: samma som när en widget ändras i GK Launcher, ui/WidgetRedigering.kt).
 * Håll inne på kortets rubrik, eller välj Ändra med fingret i kugghjulet: kortet får en ram med grepp i hörn och kanter, resten tonas ner
 * och ett kort med knappar säger vad som händer. Här finns bara det som syns. Platser, storlekar och själva draget ligger i kort.js.
 * Finns bara i appen: på datorn och i GK Admin ändras korten som förut. Stilen ligger i appen.css (.ka-).
 * Allt som läggs i fliken har _utanHojd, annars lägger kort.js ut korten på nytt varje gång ramen ändras. */
(function () {
  'use strict';
  if (!window.HubAppen) return;
  var K = null;           // kort.js: elFor, platser, namn, matt, foljer, taBort, panel, tatt
  var nu = null;          // { v, id, el, r: kortets ruta i fliken, drar: null | { horn, x, y, mal }, fin }
  var lugn = matchMedia('(prefers-reduced-motion: reduce)');
  var ram, yta, matt, flyttm, plats, ljus, kort, rub, text, knappar, fin, taBort, grepp = {};
  var IK = {
    bort: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
    fin: '<path d="M4 8h9M17 8h3M4 16h3M11 16h9"/><circle cx="15" cy="8" r="2"/><circle cx="9" cy="16" r="2"/>',
    klar: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', flytta: '<path d="M12 3v18M3 12h18M9.5 5.5 12 3l2.5 2.5M9.5 18.5 12 21l2.5-2.5M5.5 9.5 3 12l2.5 2.5M18.5 9.5 21 12l-2.5 2.5"/>'
  };
  function el(tag, cls, barn) {
    var e = document.createElement(tag); if (cls) e.className = cls; if (tag === 'button') e.type = 'button';
    [].concat(barn == null ? [] : barn).forEach(function (b) { e.append(b); });
    e._utanHojd = true;
    return e;
  }
  function ikon(p) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>'; }
  function tal(n) { return String(n).replace('.', ','); }
  function mellan(x, a, b) { return Math.max(a, Math.min(b, x)); }

  function knapp(cls, bild, namn, fn) {
    var i = el('i'), b = el('button', 'ka-knapp ' + cls, [i, el('span', null, namn)]);
    i.innerHTML = bild;
    b.addEventListener('click', fn);
    return b;
  }
  function bygg() {
    ram = el('div', 'ka-ram'); yta = el('div', 'ka-yta'); matt = el('b', 'ka-matt'); flyttm = el('i', 'ka-flytt');
    flyttm.innerHTML = ikon(IK.flytta);
    ram.append(yta, flyttm, matt);
    ['nw', 'ne', 'sw', 'se', 'n', 's', 'w', 'e'].forEach(function (h) {
      var g = grepp[h] = el('i', 'ka-grepp ka-' + h + (h.length === 2 ? ' ka-horn' : ''));
      // Vinkeln ritas som övre vänstra hörnet och speglas till de andra i appen.css
      g.innerHTML = h.length === 2 ? '<svg viewBox="0 0 36 36" aria-hidden="true"><path/><path/></svg>' : '<u></u>';
      g.addEventListener('pointerdown', function (e) { if (nu && e.button === 0) { e.preventDefault(); nu.v.borja(e, nu.el, h); } });
      ram.append(g);
    });
    yta.addEventListener('pointerdown', tagIKortet); flyttm.addEventListener('pointerdown', tagIKortet);
    plats = el('div', 'ka-plats'); plats.innerHTML = '<svg aria-hidden="true"><rect/></svg>';
    ljus = [el('i', 'ka-ljus'), el('i', 'ka-ljus svag')];

    rub = el('b'); text = el('span'); fin = el('div', 'ka-fin');
    taBort = knapp('fara', ikon(IK.bort), 'Ta bort', function () { var n = nu; stang(); K.taBort(n.v, n.id); });
    knappar = el('div', 'ka-knappar', [
      taBort,
      knapp('', ikon(IK.fin), 'Finjustera', function () { nu.fin = true; ritaFin(); lagg(); }),
      knapp('', K.ikon('kugg'), 'Inställningar', function () { K.panel(nu.v, nu.id); }),
      knapp('klar', ikon(IK.klar), 'Klar', stang)
    ]);
    kort = el('div', 'ka-kort', [el('div', 'ka-text', [rub, text]), el('div', 'ka-fall', el('div', null, [knappar, fin]))]);
    kort.setAttribute('role', 'dialog'); kort.setAttribute('aria-label', 'Ändra kortet');
    new ResizeObserver(function () { if (nu && !nu.drar) lagg(); }).observe(kort);
  }

  /* ---------- Finjustera: ett litet steg i taget ---------- */
  function ritaFin() {
    knappar.hidden = nu.fin; fin.hidden = !nu.fin;
    if (!nu.fin) return;
    var m = K.matt(nu.v, nu.id);
    function rad(namn, varde, minst, mest, satt) {
      function kn(tecken, etikett, n) {
        var b = el('button', 'ka-steg', tecken);
        b.setAttribute('aria-label', etikett); b.disabled = n < minst || n > mest;
        b.addEventListener('click', function () { satt(n); ritaFin(); var igen = fin.querySelector('[aria-label="' + etikett + '"]'); if (igen) igen.focus({ preventScroll: true }); });
        return b;
      }
      return el('div', 'ka-rad', [el('span', null, namn), kn('−', namn + ' mindre', varde - K.steg), el('b', null, tal(varde)), kn('+', namn + ' större', varde + K.steg)]);
    }
    var folj = el('button', 'ka-val', 'Följ innehållet'), tillbaka = el('button', 'ka-val', 'Tillbaka'), klar = el('button', 'ka-val klar', 'Klar');
    folj.setAttribute('aria-pressed', String(m.foljer));
    folj.addEventListener('click', function () { K.satt(nu.v, nu.id, { h: m.foljer ? m.h : 'a' }); ritaFin(); });
    tillbaka.addEventListener('click', function () { nu.fin = false; ritaFin(); lagg(); }); klar.addEventListener('click', stang);
    fin.replaceChildren(
      rad('Bredd', m.w, Math.min(m.minst, nu.v.kol), nu.v.kol, function (n) { K.satt(nu.v, nu.id, { w: n }); }),
      rad('Höjd', m.h, 1, m.mest, function (n) { K.satt(nu.v, nu.id, { h: n }); }),
      el('div', 'ka-rad', [tillbaka, folj, klar]));
  }

  /* ---------- Ta i mitten av kortet för att flytta det ---------- */
  function tagIKortet(e) {
    if (!nu || e.button !== 0) return;
    var n = nu, hall = null, hog = e.currentTarget === yta && yta.classList.contains('hog');
    function borja() { slut(); if (nu === n) n.v.borja(e, n.el, null); }
    function ror(ev) {
      if (Math.abs(ev.clientX - e.clientX) + Math.abs(ev.clientY - e.clientY) < 7) return;
      // Ett kort som är nästan lika högt som skärmen måste gå att rulla förbi: där flyttar man genom att hålla inne, eller i märket i mitten
      if (hog) slut(); else borja();
    }
    function slut() { clearTimeout(hall); document.removeEventListener('pointermove', ror); document.removeEventListener('pointerup', slut); document.removeEventListener('pointercancel', slut); }
    if (hog) hall = setTimeout(borja, 350);
    document.addEventListener('pointermove', ror); document.addEventListener('pointerup', slut); document.addEventListener('pointercancel', slut);
  }

  /* ---------- Ramen ---------- */
  function sattRam(r) {
    var s = ram.style;
    s.left = r.l + 'px'; s.top = r.t + 'px'; s.width = r.w + 'px'; s.height = r.h + 'px';
    ram.classList.toggle('smal', r.w < 96); ram.classList.toggle('lag', r.h < 96);
  }
  /** Två ljus mitt emot varandra som sakta går runt kortet. Bara transform rör sig. */
  function lys(r) {
    var x = r.l + r.w / 2, y = r.t + r.h / 2, steg = 32;
    ljus.forEach(function (l, i) {
      var tid = l._gang ? l._gang.currentTime : 0, bilder = [];
      for (var n = 0; n <= steg; n++) {
        var v = (n / steg + i / 2) * 2 * Math.PI;
        bilder.push({ transform: 'translate(' + (x + r.w / 2 * Math.cos(v)).toFixed(1) + 'px,' + (y + r.h / 2 * Math.sin(v)).toFixed(1) + 'px)' });
      }
      if (l._gang) l._gang.cancel();
      l._gang = l.animate(bilder, { duration: 9000, iterations: Infinity });
      l._gang.currentTime = lugn.matches ? 900 : tid;
      if (lugn.matches) l._gang.pause();
    });
  }
  function ruta() { var s = nu.el.style; return { l: parseFloat(s.left) || 0, t: parseFloat(s.top) || 0, w: parseFloat(s.width) || 0, h: parseFloat(s.height) || 0 }; }
  /** kort.js har lagt ut fliken: ramen följer kortet, och läget slutar om kortet inte finns kvar. */
  function folj(v) {
    if (!nu) return;
    if (nu.v !== v || !v.rot.offsetParent) { if (nu.v.rot.offsetParent) return; stang(); return; }
    var e = K.elFor(v, nu.id);
    if (!e || !e.isConnected || e.hidden) { stang(); return; }
    if (e !== nu.el) { nu.el.classList.remove('ka-vald'); nu.el = e; }
    e.classList.add('ka-vald');
    if (nu.drar) {
      var p = v.landa;
      if (p && !nu.drar.horn) { plats.style.left = p.l + 'px'; plats.style.top = p.t + 'px'; plats.style.width = p.w + 'px'; plats.style.height = p.h + 'px'; }
      return;
    }
    var r = ruta(), g = nu.r;
    if (!g || g.l !== r.l || g.t !== r.t || g.w !== r.w || g.h !== r.h) {
      nu.r = r; sattRam(r); lys(r);
      yta.classList.toggle('hog', r.h > innerHeight * 0.6);
    }
    // På en smal skärm börjar varje kort direkt under det förra, som i launcherns flöde: där finns inget att dra i upptill
    ram.classList.toggle('ka-flode', K.tatt(v));
    lagg();
  }

  /* ---------- Kortet med knapparna ---------- */
  function nederkant() { var n = document.querySelector('nav.ap-rad'), t = n && n.offsetHeight ? n.offsetTop : innerHeight; return t - 10; }
  /** Platsen som täcker så lite som möjligt av greppen: längst ner, en bit upp i kortet eller överst. Hörnen räknas mest, sedan mitten. Som kortPlats i launchern. */
  function kortPlats(topp, botten, hojd, ned, upp) {
    var nere = ned - hojd, mitt = (topp + botten) / 2, flode = ram.classList.contains('ka-flode');
    function tacker(y) {
      function band(a, b) { return y < b && y + hojd > a; }
      return (band(botten - 40, botten + 18) ? 4 : 0) + (!flode && band(topp - 18, topp + 40) ? 4 : 0) + (band(mitt - 24, mitt + 24) ? 1 : 0);
    }
    return [nere, mellan(botten - 48 - hojd, upp, nere), Math.min(upp, nere)].reduce(function (a, y) { return tacker(y) < tacker(a) ? y : a; });
  }
  function lagg() {
    if (!nu || !nu.r) return;
    var ned = nederkant(), upp = 10, h = kort.offsetHeight, y;
    if (nu.drar) {
      // Medan man drar är bara texten kvar. Den håller sig undan från fingret.
      h = kort.firstChild.offsetHeight;
      if (nu.drar.y > innerHeight * 0.55) nu.uppe = true; else if (nu.drar.y < innerHeight * 0.4) nu.uppe = false;
      y = nu.uppe ? upp : ned - h;
    } else {
      var topp = nu.v.rot.getBoundingClientRect().top + nu.r.t;
      y = kortPlats(topp, topp + nu.r.h, h, ned, upp);
    }
    kort.style.transform = 'translateY(' + Math.round(y) + 'px)';
  }
  /** Rullar fram kortets underkant om den ligger utanför skärmen, så att hörnen går att nå. */
  function rullaFram() {
    var topp = nu.v.rot.getBoundingClientRect().top + nu.r.t, botten = topp + nu.r.h, ned = nederkant() - 24, d = 0;
    if (nu.r.h > ned - 16) return;
    if (botten > ned) d = botten - ned; else if (topp < 16) d = topp - 16;
    if (d) window.scrollBy({ top: d, behavior: lugn.matches ? 'auto' : 'smooth' });
  }
  function sagText() {
    var d = nu.drar, namn = K.namn(nu.v, nu.id);
    if (!d) { rub.textContent = namn; text.textContent = 'Dra i mitten för att flytta, i kanten för att ändra storlek'; return; }
    if (d.mal) { rub.textContent = 'Stapla'; text.textContent = 'Släpp för att lägga ihop med ' + K.namn(nu.v, d.mal); return; }
    if (!d.horn) { rub.textContent = 'Flyttar ' + namn; text.textContent = 'Släpp för att lägga kortet i den streckade ramen'; return; }
    rub.textContent = d.horn.length === 2 ? 'Ändrar storleken' : d.horn === 'w' || d.horn === 'e' ? 'Ändrar bredden' : 'Ändrar höjden';
    text.textContent = d.matt + ' rutor';
  }

  /* ---------- Läget av och på ---------- */
  function valj(v, id) {
    var e = K.elFor(v, id);
    if (!e) return;
    if (!ram) bygg();
    if (nu && (nu.v !== v)) stang();
    if (nu && nu.id === id) return;
    var nytt = !nu;
    if (nu) nu.el.classList.remove('ka-vald');
    nu = { v: v, id: id, el: e, r: null, drar: null, fin: false, uppe: false };
    var rund = parseFloat(getComputedStyle(e).borderTopLeftRadius) || 14;
    ram.style.setProperty('--ka-rund', rund + 'px'); plats.querySelector('rect').setAttribute('rx', rund);
    // Vinkeln följer kortets rundning. Rutan börjar 6 px utanför hörnet.
    var bana = 'M6 ' + (rund + 13) + 'V' + (rund + 6) + 'Q6 6 ' + (rund + 6) + ' 6H' + (rund + 13);
    ram.querySelectorAll('.ka-horn path').forEach(function (p) { p.setAttribute('d', bana); });
    taBort.hidden = K.stapel(v, id);
    if (nytt) {
      v.rot.classList.add('ka-pa'); document.body.classList.add('ka-lage');
      v.rot.append(ljus[0], ljus[1], plats, ram); document.body.append(kort);
      window.addEventListener('scroll', rullat, { passive: true });
      document.addEventListener('click', klick, true); document.addEventListener('keydown', esc);
    }
    // Ramen ska komma fram på sin plats, inte åka dit från det förra kortet
    ram.classList.remove('fram'); ritaFin(); sagText(); folj(v);
    void ram.offsetWidth; ram.classList.add('fram'); kort.classList.add('fram');
  }
  function stang() {
    if (!nu) return;
    var n = nu; nu = null;
    n.el.classList.remove('ka-vald');
    n.v.rot.classList.remove('ka-pa', 'ka-lyft'); document.body.classList.remove('ka-lage');
    ljus.forEach(function (l) { if (l._gang) { l._gang.cancel(); l._gang = null; } l.remove(); });
    plats.remove(); ram.remove(); kort.remove(); ram.classList.remove('fram', 'drar', 'lyft'); kort.classList.remove('fram', 'drar');
    window.removeEventListener('scroll', rullat); document.removeEventListener('click', klick, true); document.removeEventListener('keydown', esc);
  }
  var vantar = false, slappt = 0;
  function rullat() { if (vantar) return; vantar = true; requestAnimationFrame(function () { vantar = false; lagg(); }); }
  function esc(e) { if (e.key === 'Escape' && !document.querySelector('.kp-bg')) stang(); }
  /** Ett tryck på ett annat kort väljer det, ett tryck bredvid korten avslutar. Raden längst ner fungerar som vanligt. */
  function klick(e) {
    if (e.target.closest('.ka-kort, .kp-bg')) return;
    if (Date.now() - slappt < 400 || e.target.closest('.ka-ram')) { e.preventDefault(); e.stopPropagation(); return; }
    if (e.target.closest('nav.ap-rad, .svep-panel, .svep-bak')) { stang(); return; }
    e.preventDefault(); e.stopPropagation();
    var k = nu.v.rot.contains(e.target) && (e.target.closest('.stapel') || e.target.closest('.kort'));
    if (!k) { stang(); return; }
    valj(nu.v, k.dataset.id); rullaFram();
  }

  /* ---------- Från draget i kort.js ---------- */
  /** r: rutan under fingret i flikens mått, matt: [bredd, höjd] i rutor, mal: kortet man staplar på om man släpper. */
  function drar(o) {
    if (!nu) return;
    var forsta = !nu.drar, d = nu.drar = { horn: o.horn, y: o.y, mal: o.mal, matt: tal(o.matt[0]) + ' × ' + tal(o.matt[1]) };
    if (forsta) {
      ram.classList.add('drar'); kort.classList.add('drar'); ram.classList.toggle('lyft', !o.horn); nu.v.rot.classList.toggle('ka-lyft', !o.horn);
      Object.keys(grepp).forEach(function (h) { grepp[h].classList.toggle('halls', h === o.horn); });
      if (!o.horn) folj(nu.v);
    }
    sattRam(o.r); matt.textContent = d.matt;
    plats.classList.toggle('dold', !!o.mal);
    sagText(); lagg();
  }
  /** Fingret har släppt. */
  function klart() {
    if (!nu) return;
    slappt = Date.now(); nu.drar = null; nu.r = null;
    ram.classList.remove('drar', 'lyft'); kort.classList.remove('drar'); nu.v.rot.classList.remove('ka-lyft');
    folj(nu.v);
    if (nu) { sagText(); ritaFin(); rullaFram(); }
  }

  window.HubKortram = {
    koppla: function (api) { K = api; }, valj: valj, stang: stang, folj: folj, drar: drar, klart: klart,
    pa: function (v) { return !!nu && (!v || nu.v === v); }, nederkant: nederkant
  };
})();
