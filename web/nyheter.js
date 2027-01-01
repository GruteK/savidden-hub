/* Nyheter (Niklas 2026-12-20): kortet "nyheter" på Översikten med rubriker från SVT Nyheter och Norrtelje Tidning
 * (backend Nyheter.js, action "nyheter", cache 15 min). Bara läsning; en artikel öppnas hos tidningen i ny flik.
 * Layout Trumma (standard) rullar som kalenderwidgeten i GK Launcher: korten ligger platta i vila och böjs runt en
 * trumma medan de rullar (bortersta tonas, krymper och suddas). Var 6:e sekund rullar den fram en artikel; mushjul
 * eller drag rullar för hand, muspekaren över kortet pausar. Layout Lista = vanlig rullbar lista utan animation. */
(function () {
  'use strict';
  var NYCKEL = 'hub:nyheter';
  var KALLA = { svt: 'SVT', nt: 'NT' };
  var C, data = null, hamtar = false, senast = 0, fel = null, vy = null, timer = null;
  var lugn = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  try { data = JSON.parse(localStorage.getItem(NYCKEL) || 'null'); } catch (e) { data = null; }

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function kort() { var k = HubKort.visad('now', 'nyheter'); return k && k.querySelector('.nyh'); }
  function vald(h) { var k = h && h.closest('.kort'); return (k && k.dataset.vald || '').toLowerCase(); }
  function tid(t) {
    if (!t) return '';
    var d = new Date(t), nu = new Date();
    var hm = d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
    var dagar = Math.round((new Date(nu.toDateString()) - new Date(d.toDateString())) / 86400000);
    if (dagar <= 0) return hm;
    if (dagar === 1) return 'igår ' + hm;
    return d.toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' });
  }

  function hamta(maxAlder, klar) {
    if (hamtar || !C) return;
    var a = data ? Date.now() - data.hamtad : Infinity;
    if (a < maxAlder || Date.now() - senast < 60000) return;
    hamtar = true; senast = Date.now();
    C.api('nyheter').then(function (d) {
      data = Object.assign({}, d, { hamtad: Date.now() }); fel = null;
      try { localStorage.setItem(NYCKEL, JSON.stringify(data)); } catch (e) { /* fullt */ }
    }, function (e) { fel = e && e.message || 'Nyheterna svarar inte'; })
      .then(function () { hamtar = false; rita(); if (klar) klar(); });
  }

  function artikel(n) {
    var a = el('a', 'nyh-art nyh-' + n.k);
    a.href = n.lank; a.target = '_blank'; a.rel = 'noopener noreferrer';
    if (n.bild) {
      var img = el('img', 'nyh-bild'); img.src = n.bild; img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', function () { img.remove(); });
      a.appendChild(img);
    }
    var txt = el('div', 'nyh-txt');
    var rad = el('div', 'nyh-rad');
    rad.appendChild(el('span', 'nyh-kalla', KALLA[n.k] || n.k));
    rad.appendChild(el('span', 'nyh-tid', tid(n.t)));
    txt.appendChild(rad);
    txt.appendChild(el('b', 'nyh-titel', n.titel));
    if (n.text) txt.appendChild(el('span', 'nyh-ingress', n.text));
    a.appendChild(txt);
    return a;
  }

  /* ---------- Trumman ---------- */
  var trumma = null;
  function stoppaTrumma() { if (trumma) { cancelAnimationFrame(trumma.raf); clearInterval(trumma.steg); trumma = null; } }

  function startaTrumma(h, lista) {
    stoppaTrumma();
    var ram = el('div', 'nyh-trumma');
    var noder = lista.map(function (n) { var a = artikel(n); ram.appendChild(a); return a; });
    h.appendChild(ram);
    var s = { p: 0, mal: 0, bend: 0, boost: 0, paus: false, sist: 0, raf: 0, steg: 0, drag: null };
    trumma = s;
    var n = noder.length, steg = 100;

    // Ett dolt kort (annan flik, hopfällt) har höjden 0: behåll då förra måttet, vakten mäter om när kortet syns igen
    function mat() { var h = noder[0] ? noder[0].offsetHeight : 0; if (h) steg = h + 8; }
    function rita2() {
      var H = ram.clientHeight, mid = H / 2, r = Math.max(1, mid / 1.18);
      noder.forEach(function (a, i) {
        var rel = ((i - s.p) % n + n) % n;
        if (rel > n - 1.5) rel -= n;                     // en artikel ovanför toppen kan rulla in
        var y = rel * steg;
        if (y > H + steg || y < -2 * steg) { a.style.visibility = 'hidden'; return; }
        a.style.visibility = '';
        var c = y + a.offsetHeight / 2, d = c - mid;
        var th = Math.max(-1.5, Math.min(1.5, d / r)) * s.bend;
        var cs = Math.cos(th);
        var ty = y + (r * Math.sin(th) - d * s.bend) * 1 + d * 0.05 * s.boost;
        var sc = (0.8 + 0.2 * cs) * (1 + 0.05 * s.boost);
        var alfa = s.bend > 0.001 ? Math.max(0, Math.min(1, (cs - 0.2) / 0.6)) : 1;
        // Utanför kortet tonas de ut även i vila, så att de inte klipps hårt.
        if (y + a.offsetHeight > H) alfa *= Math.max(0, 1 - (y + a.offsetHeight - H) / steg);
        if (y < 0) alfa *= Math.max(0, 1 + y / steg);
        var far = 1 - cs, blur = far > 0.18 ? 6 * Math.min(1, (far - 0.18) / 0.5) : 0;
        a.style.transform = 'translateY(' + ty.toFixed(1) + 'px) rotateX(' + (-th * 180 / Math.PI * (0.75 + 0.35 * s.boost)).toFixed(2) + 'deg) scale(' + sc.toFixed(3) + ')';
        a.style.opacity = alfa.toFixed(3);
        a.style.filter = blur > 0.2 && !window.HubAppen ? 'blur(' + blur.toFixed(1) + 'px)' : '';
        a.tabIndex = rel >= -0.5 && y < H ? 0 : -1;
      });
    }
    function loop(t) {
      if (s !== trumma) return;
      var dt = s.sist ? Math.min(64, Math.max(1, t - s.sist)) : 16; s.sist = t;
      var fore = s.p;
      if (!s.drag) s.p += (s.mal - s.p) * Math.min(1, 0.075 * dt / 16);
      if (Math.abs(s.mal - s.p) < 0.0005) s.p = s.mal;
      var fart = Math.abs(s.p - fore) * steg / dt;          // px per ms
      if (fart > 0) s.boost = Math.min(1, s.boost + fart * dt / 260);
      s.boost = s.boost > 0.002 ? s.boost * Math.pow(0.9, dt / 16) : 0;
      var ror = !!s.drag || Math.abs(s.mal - s.p) > 0.02 || s.boost > 0.05;
      s.bend += ((ror ? 1 : 0) - s.bend) * Math.min(1, (ror ? 0.22 : 0.08) * dt / 16);
      if (!ror && s.bend < 0.003) s.bend = 0;
      if (lugn.matches) { s.p = s.mal; s.bend = 0; s.boost = 0; }
      rita2();
      // Står allt stilla vilar trumman tills något flyttar den, i stället för att räkna om sig i varje bildruta
      s.raf = s.drag || s.p !== s.mal || s.boost || s.bend ? requestAnimationFrame(loop) : 0;
    }
    function vak() { if (s === trumma && !s.raf) { s.sist = 0; s.raf = requestAnimationFrame(loop); } }
    mat(); rita2();
    var ro = new ResizeObserver(function () { mat(); vak(); }); ro.observe(ram); noder.forEach(function (a) { ro.observe(a); });
    if (n > 1) s.steg = setInterval(function () { if (!s.paus && !document.hidden && !s.drag && ram.offsetParent) { s.mal = Math.round(s.mal) + 1; vak(); } }, 6000);
    ram.addEventListener('mouseenter', function () { s.paus = true; });
    ram.addEventListener('mouseleave', function () { s.paus = false; });
    ram.addEventListener('wheel', function (e) {
      e.preventDefault();
      s.mal = Math.round(s.mal + Math.sign(e.deltaY) * Math.max(1, Math.min(3, Math.abs(e.deltaY) / 80)));
      vak();
    }, { passive: false });
    // Drag med finger eller mus: följer pekaren, släpper till närmaste artikel. Ett kort drag räknas inte som klick.
    ram.addEventListener('pointerdown', function (e) { s.drag = { y: e.clientY, p: s.p, flytt: 0, id: e.pointerId }; vak(); });
    ram.addEventListener('pointermove', function (e) {
      if (!s.drag) return;
      var dy = e.clientY - s.drag.y; s.drag.flytt = Math.max(s.drag.flytt, Math.abs(dy));
      if (s.drag.flytt > 6) {
        if (!ram.hasPointerCapture(s.drag.id)) try { ram.setPointerCapture(s.drag.id); } catch (x) { /* redan släppt */ }
        s.p = s.drag.p - dy / steg; s.mal = s.p;
      }
    });
    function slapp() {
      if (!s.drag) return;
      var flyttat = s.drag.flytt > 6; s.drag = null;
      s.mal = Math.round(s.p); vak();
      if (!flyttat) return;
      var stopp = function (ev) { ev.preventDefault(); ev.stopPropagation(); };
      ram.addEventListener('click', stopp, true);
      setTimeout(function () { ram.removeEventListener('click', stopp, true); }, 80);
    }
    ram.addEventListener('pointerup', slapp);
    ram.addEventListener('pointercancel', slapp);
    ram.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { s.mal = Math.round(s.mal) + 1; vak(); e.preventDefault(); }
      if (e.key === 'ArrowUp') { s.mal = Math.round(s.mal) - 1; vak(); e.preventDefault(); }
    });
  }

  function rita() {
    var h = kort();
    if (!h) { stoppaTrumma(); return; }
    var lista = data && data.lista || [];
    stoppaTrumma();
    h.replaceChildren();
    if (!lista.length) { h.appendChild(el('p', 'muted', fel || (data ? 'Inga nyheter just nu.' : 'Hämtar nyheter…'))); return; }
    var felKallor = (data.kallor || []).filter(function (k) { return k.fel; });
    if (felKallor.length) h.appendChild(el('p', 'muted small nyh-fel', felKallor.map(function (k) { return k.namn + ' svarar inte just nu'; }).join(' · ')));
    if (vald(h) === 'lista') {
      var l = el('div', 'nyh-lista');
      lista.forEach(function (n) { l.appendChild(artikel(n)); });
      h.appendChild(l);
    } else startaTrumma(h, lista);
  }

  /* Samlad info bakom kortets ikon (kortinfo.js) */
  HubKortInfo.reg(['now.nyheter'], function () {
    var l = data && data.nyheter || [], dygn = l.filter(function (n) { return n.t && Date.now() - new Date(n.t) < 864e5; }).length;
    return {
      tal: l.length ? [[String(l.length), 'nyheter'], [String(dygn), 'senaste dygnet'], [tid(l[0].t) || '–', 'den senaste']] : [],
      kallor: data && data.kallor && data.kallor.length && !fel ? data.kallor.map(function (k) { var x = HubKortInfo.kalla(k.namn, data.hamtad, k.fel && 'Svarar inte just nu'); if (!k.fel) x.text = 'Svarar, ' + k.antal + ' st hämtade ' + HubKortInfo.nar(data.hamtad); return x; })
        : [HubKortInfo.kalla('Nyheterna', data && data.hamtad, fel)]
    };
  });

  window.HubNyheter = {
    /** Till kortet Dagen: det som är hämtat, och hämtning när det är dags. */
    las: function () { return data; },
    hamta: function (core, klar) { C = core; hamta(10 * 60000, klar); },
    render: function (core, v) {
      C = core; vy = v;
      if (v !== 'now' || !kort()) { clearInterval(timer); timer = null; stoppaTrumma(); return; }
      var h = kort();
      // Rita inte om trumman vid varje omritning av Översikten, bara när layouten byts eller den saknas.
      var lay = vald(h);
      if (!trumma || !h || !h.contains(document.querySelector('.nyh-trumma')) || (h.dataset.lay || '') !== lay) { if (h) h.dataset.lay = lay; rita(); }
      hamta(10 * 60000);
      clearInterval(timer);
      timer = setInterval(function () { if (!document.hidden && vy === 'now') hamta(10 * 60000); }, 60000);
    }
  };
})();
