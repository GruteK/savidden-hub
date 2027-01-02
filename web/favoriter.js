/* Favoriterna i Smarta hem (Niklas 2027-01-02: "ett nytt kort där man kan välja favoriter, den som troligen kommer användas mest på
 * platta/telefon"). Här ligger vilka enheter som är valda och rutan där man väljer. Själva kortet ritas av smart.js.
 *
 * Valet följer inloggningen (backend/Favoriter.js) och sparas lokalt i hub:fav, så att kortet är framme direkt. Går det inte att spara i
 * hubben ligger valet kvar här och skickas igen nästa gång. */
(function () {
  'use strict';
  var NYCKEL = 'hub:fav', MAX = 60, C = null, hamtad = 0, hamtar = false, skickar = false, andrad = function () {}, v = { vem: '', ids: [], osparat: false };
  function jag() { try { return localStorage.getItem('hub:jag') || ''; } catch (e) { return ''; } }
  function las() {
    var x = null;
    try { x = JSON.parse(localStorage.getItem(NYCKEL) || 'null'); } catch (e) { /* trasigt */ }
    v = x && Array.isArray(x.ids) && x.vem === jag() ? x : { vem: jag(), ids: [], osparat: false };   // två personer kan dela webbläsare
  }
  function spara() { try { localStorage.setItem(NYCKEL, JSON.stringify(v)); } catch (e) { /* fullt */ } }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function ikon(n, cls) { var s = el('span', cls); s.innerHTML = HubKort.ikon(n); return s; }

  function skicka() {
    if (skickar || !C) return;
    var ids = v.ids.slice(), vem = v.vem;
    skickar = true;
    C.api('smartFavoriter', { gor: 'satt', ids: ids }).then(function () {
      if (v.vem === vem && JSON.stringify(v.ids) === JSON.stringify(ids)) { v.osparat = false; spara(); }
    }, function (e) { console.warn('Favoriter:', e && e.message); return true; }).then(function (fel) {
      skickar = false;
      if (!fel && v.osparat) skicka();                             // ändrat igen medan det skickades
    });
  }
  function satt(ids) { v.ids = ids.slice(0, MAX); v.osparat = true; spara(); skicka(); andrad(); }

  /** Hämtar valet när kortet visas, högst var femte minut. */
  function farska(core, nar) {
    C = core; andrad = nar;
    if (v.vem !== jag()) { las(); hamtad = 0; }
    if (hamtar || skickar || Date.now() - hamtad < 5 * 60000) return;
    hamtad = Date.now();
    if (v.osparat) { skicka(); return; }
    hamtar = true;
    var vem = v.vem;
    C.api('smartFavoriter', { gor: 'las' }).then(function (d) {
      if (v.osparat || v.vem !== vem || !d || !Array.isArray(d.ids) || JSON.stringify(d.ids) === JSON.stringify(v.ids)) return;
      v.ids = d.ids; spara(); andrad();
    }, function (e) { console.warn('Favoriter:', e && e.message); }).then(function () { hamtar = false; });
  }

  /** Rutan där man väljer. hamtaGrupper() ger [{ namn, ikon, enheter: [{ id, name }] }]. */
  function valj(hamtaGrupper) {
    var grupper = hamtaGrupper(), namn = {}, valda = v.ids.slice(), oppna = {};
    grupper.forEach(function (g) { g.enheter.forEach(function (d) { namn[d.id] = { namn: d.name, ikon: g.ikon }; }); });
    var bg = el('div', 'kp-bg'), ruta = el('div', 'kp smh-kp fav-kp'), huv = el('div', 'kp-huv'), x = el('button', 'kp-stang', '×'), kropp = el('div', 'fav-kropp'), fot = el('div', 'kp-fot');
    ruta.setAttribute('role', 'dialog'); ruta.setAttribute('aria-modal', 'true'); ruta.setAttribute('aria-label', 'Välj favoriter');
    x.type = 'button'; x.setAttribute('aria-label', 'Stäng');
    huv.append(el('b', null, 'Välj favoriter'), x);
    function flytta(id, steg) {
      var syns = valda.filter(function (i) { return namn[i]; }), med = syns[syns.indexOf(id) + steg];
      if (!med) return;
      var a = valda.indexOf(id), b = valda.indexOf(med);
      valda[a] = med; valda[b] = id; rita(id, steg);
    }
    function pil(id, steg, av) {
      var b = el('button', 'fav-pil' + (steg < 0 ? ' upp' : '')); b.type = 'button'; b.innerHTML = HubKort.ikon('pil'); b.disabled = av; b.dataset.flytta = id + steg;
      b.setAttribute('aria-label', 'Flytta ' + namn[id].namn + (steg < 0 ? ' uppåt' : ' nedåt'));
      b.addEventListener('click', function () { flytta(id, steg); });
      return b;
    }
    function rita(id, steg) {
      var rull = ruta.scrollTop, barn = [], syns = valda.filter(function (i) { return namn[i]; });
      if (syns.length) {
        var l = el('div', 'fav-valda');
        syns.forEach(function (i, n) {
          var r = el('div', 'fav-rad'), bort = el('button', 'fav-pil', '×'); bort.type = 'button';
          bort.setAttribute('aria-label', 'Ta bort ' + namn[i].namn + ' ur favoriterna');
          bort.addEventListener('click', function () { valda.splice(valda.indexOf(i), 1); rita(); });
          r.append(ikon(namn[i].ikon, 'fav-ik'), el('span', 'fav-namn', namn[i].namn), pil(i, -1, n === 0), pil(i, 1, n === syns.length - 1), bort);
          l.append(r);
        });
        barn.push(el('div', 'kp-etikett', 'Valda, i den ordning de visas'), l);
      }
      barn.push(el('div', 'kp-etikett', syns.length ? 'Lägg till fler' : 'Tryck på det du vill ha framme'));
      grupper.forEach(function (g, n) {
        var d = el('details', 'kp-flik'), rub = el('summary'), post = el('div', 'kp-lista'), antal = g.enheter.filter(function (e) { return valda.indexOf(e.id) >= 0; }).length;
        d.open = oppna[g.namn] == null ? n === 0 && !syns.length : oppna[g.namn];
        d.addEventListener('toggle', function () { oppna[g.namn] = d.open; });
        rub.innerHTML = HubKort.ikon('pil');
        rub.append(el('b', null, g.namn), el('small', null, g.enheter.length + (antal ? ', ' + antal + (antal === 1 ? ' vald' : ' valda') : '')));
        g.enheter.forEach(function (e) {
          var b = el('button', 'kp-post'), pa = valda.indexOf(e.id) >= 0; b.type = 'button'; b.dataset.id = e.id;
          b.innerHTML = HubKort.ikon(g.ikon) + '<span></span>' + HubKort.ikon('bock'); b.querySelector('span').textContent = e.name;
          b.setAttribute('aria-pressed', String(pa)); b.disabled = !pa && valda.length >= MAX;
          b.addEventListener('click', function () {
            if (pa) valda.splice(valda.indexOf(e.id), 1); else valda.push(e.id);
            // Listan överst växer eller krymper: det man trycker på ska ligga kvar under fingret
            var fore = b.getBoundingClientRect().top; rita();
            var ny = [].filter.call(kropp.querySelectorAll('.kp-post'), function (q) { return q.dataset.id === e.id; })[0];
            if (ny) { ruta.scrollTop += ny.getBoundingClientRect().top - fore; ny.focus({ preventScroll: true }); }
          });
          post.append(b);
        });
        d.append(rub, post); barn.push(d);
      });
      kropp.replaceChildren.apply(kropp, barn);
      ruta.scrollTop = rull;
      if (id) { var p = [].filter.call(kropp.querySelectorAll('.fav-pil'), function (q) { return q.dataset.flytta === id + steg; })[0]; if (p) p.focus({ preventScroll: true }); }
    }
    function stang() { bg.remove(); document.removeEventListener('keydown', esc); }
    function esc(e) { if (e.key === 'Escape') stang(); }
    var ok = el('button', 'knapp prim', 'Spara'), av = el('button', 'knapp', 'Avbryt'); ok.type = av.type = 'button';
    ok.addEventListener('click', function () { stang(); satt(valda); });
    av.addEventListener('click', stang); x.addEventListener('click', stang);
    bg.addEventListener('click', function (e) { if (e.target === bg) stang(); });
    document.addEventListener('keydown', esc);
    fot.append(ok, av);
    ruta.append(huv, el('p', 'muted small', 'Favoriterna följer med till datorn, plattan och telefonen när du är inloggad där.'), kropp, fot);
    rita(); bg.append(ruta); document.body.append(bg);
  }

  las();
  window.HubFavoriter = { ids: function () { return v.ids; }, satt: satt, farska: farska, valj: valj };
})();
