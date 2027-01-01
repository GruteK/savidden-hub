/* Andra kameror (Niklas 2026-12-25): kortet "webbkam" på fliken Kameror med stillbilder från andra ställen, t.ex.
 * Trafikverkets kamera vid Bagghusbron (samma bild som i GK Launcher). Egna kameror ligger i kortet kameror (smart.js).
 * Listan (id "webb:<namn>", namn och bildadress) kommer från backend (webbkameror) och ändras av ägaren (sattWebbkameror).
 * Webbläsaren hämtar bilderna direkt från källan, en gång i minuten medan fliken syns. */
(function () {
  'use strict';
  var NYCKEL = 'hub:webbkam', MINUT = 60000, MAX = 20;
  var FORVAL = [{ id: 'webb:bagghusbron', namn: 'Bagghusbron', url: 'https://api.trafikinfo.trafikverket.se/v2/Images/data/road.infrastructure.camera/TrafficFlowCamera_39635842.jpg?type=fullsize' }];
  var C, lista = null, hamtadLista = 0, agare = false, timer = null;
  var bilder = {};      // url -> { src, t (hämtad), forsok, fel, laddar }
  var lyssnare = null;  // den öppna stora bilden
  try { lista = JSON.parse(localStorage.getItem(NYCKEL) || 'null'); } catch (e) { lista = null; }
  if (!Array.isArray(lista)) lista = FORVAL;

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function kort() { var k = HubKort.visad('kameror', 'webbkam'); return k && k.querySelector('.smh'); }
  function klock(ms) { return new Date(ms).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' }); }
  function kalla(url) {
    try { var h = new URL(url).hostname; return /(^|\.)trafikverket\.se$/.test(h) ? 'Trafikverket' : h.replace(/^www\./, ''); } catch (e) { return ''; }
  }
  /* Trafikverkets bild utan type=fullsize är ungefär en tiondel så stor och räcker i de små rutorna */
  function liten(url) { return kalla(url) === 'Trafikverket' ? url.replace(/\?type=fullsize$/, '') : url; }
  function synliga() { return lista.filter(function (k) { return !k.dold; }); }
  function vald() { var h = kort(); return h && h.closest('.kort').dataset.vald || 'karusell'; }
  function storaBilder() { return vald() === 'stora bilder'; }
  var karusell = null;
  function under(k) {
    var b = bilder[k.url] || {}, l = bilder[liten(k.url)] || {};
    b = (b.t || 0) > (l.t || 0) ? b : l;
    return [kalla(k.url), b.t ? 'hämtad ' + klock(b.t) : ''].filter(Boolean).join(' · ');
  }

  /* ---------- Bilderna ----------
     Adressen är densamma för varje ny bild, så minuten läggs till för att webbläsaren inte ska visa en sparad kopia.
     Källor som inte tål det får adressen som den är. Den gamla bilden ligger kvar tills den nya är laddad. */
  function hamtaBild(url) {
    var b = bilder[url] || (bilder[url] = { t: 0, forsok: 0 }), nu = Date.now();
    if (b.laddar || nu - b.forsok < MINUT - 2000) return;
    b.laddar = true; b.forsok = nu;
    function prova(src, reserv) {
      var img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.onload = function () { b.src = src; b.t = Date.now(); b.fel = false; b.laddar = false; uppdatera(url); };
      img.onerror = function () { if (reserv) return prova(reserv, null); b.fel = true; b.laddar = false; uppdatera(url); };
      img.src = src;
    }
    prova(url + (url.indexOf('?') === -1 ? '?' : '&') + '_=' + Math.floor(nu / MINUT), url);
  }
  function bildram(k, full, stor) {
    var f = el('div', 'wk-bild' + (stor ? ' stor' : '')), img = el('img'), info = el('div', 'wk-info');
    img.alt = 'Senaste bilden från ' + k.namn; img.referrerPolicy = 'no-referrer'; img.decoding = 'async';
    f.append(img, info);
    f.visa = function () {
      // Den lilla bilden visas tills den stora är hämtad
      var b = full && bilder[k.url] || {}, l = bilder[liten(k.url)] || {};
      if (!full || (l.src && (!b.src || b.t < l.t - 1.5 * MINUT))) b = l;
      if (b.src && img.getAttribute('src') !== b.src) img.src = b.src;
      img.hidden = !b.src;
      info.hidden = !!b.src;
      info.textContent = b.fel ? 'Bilden gick inte att hämta' : 'Hämtar bilden…';
    };
    f.visa();
    return f;
  }
  function uppdatera(url) {
    var h = kort();
    if (h) Array.prototype.forEach.call(h.querySelectorAll('.wk-ruta'), function (r) { if (r.kamera.url === url || liten(r.kamera.url) === url) r.visa(); });
    if (lyssnare && (lyssnare.url === url || liten(lyssnare.url) === url)) lyssnare.visa();
  }
  function hamtaAlla() {
    var full = storaBilder();
    synliga().forEach(function (k) { hamtaBild(full ? k.url : liten(k.url)); });
    if (!full && vald() === 'karusell' && karusell) hamtaStor(karusell.nu());
    if (lyssnare) hamtaBild(lyssnare.url);
  }

  /** Kameran i mitten av karusellen visas stort och får den stora bilden. */
  function hamtaStor(id) { synliga().forEach(function (k) { if (nyckel(k) === id) hamtaBild(k.url); }); }
  function nyckel(k) { return k.id || k.url; }

  /* ---------- Listan ---------- */
  function sattLista(ny) {
    lista = ny;
    try { localStorage.setItem(NYCKEL, JSON.stringify(ny)); } catch (e) { /* fullt */ }
  }
  function hamtaLista() {
    if (Date.now() - hamtadLista < 5 * MINUT) return;
    hamtadLista = Date.now();
    C.api('webbkameror').then(function (d) {
      if (!d || !Array.isArray(d.lista) || JSON.stringify(d.lista) === JSON.stringify(lista)) return;
      sattLista(d.lista); rita(); hamtaAlla();
    }, function () { /* den sparade listan gäller */ });
  }

  /* ---------- Kortet ---------- */
  function rita() {
    var h = kort(); if (!h) return;
    var visas = synliga(), full = storaBilder();
    // Karusellen ligger kvar i sidan när kortet ritas om, så att den inte tappar fokus eller bilden under musen
    if (karusell && karusell.el.parentNode === h && visas.length && vald() === 'karusell') while (karusell.el.nextSibling) karusell.el.nextSibling.remove();
    else h.replaceChildren();
    if (!visas.length) h.appendChild(el('p', 'muted', lista.length ? 'Alla kameror är dolda.' : 'Inga kameror tillagda.'));
    else {
      var kar = vald() === 'karusell' && !!window.HubKarusell;
      var g = el('div', 'wk-rutor' + (full ? ' stora' : ''));
      var rutor = visas.map(function (k) {
        var r = el('button', 'wk-ruta'); r.type = 'button'; r.title = 'Visa stort'; r.kamera = k;
        var f = bildram(k, full || kar), t = el('span', 'wk-text'), u = el('span', 'smh-under');
        t.append(el('span', 'smh-namn', k.namn), u);
        f.dataset.vaxer = 'webb:' + nyckel(k); r.append(f, t);
        r.visa = function () { f.visa(); u.textContent = under(k); };
        r.visa();
        r.addEventListener('click', function () { visaStor(k); });
        return r;
      });
      if (kar) {
        if (!karusell) karusell = HubKarusell.skapa('Andra kameror', hamtaStor);
        if (karusell.el.parentNode !== h) h.appendChild(karusell.el);
        karusell.uppdatera(visas.map(function (k, i) { return { id: nyckel(k), namn: k.namn, el: rutor[i] }; }));
        hamtaStor(karusell.nu());
      } else { g.append.apply(g, rutor); h.appendChild(g); }
    }
    var fot = el('div', 'wk-fot');
    fot.appendChild(el('p', 'muted small', visas.length ? 'Stillbilder som hämtas varje minut.' : ''));
    if (agare) {
      var b = el('button', 'knapp', 'Ändra kameror'); b.type = 'button';
      b.addEventListener('click', redigera); fot.appendChild(b);
    }
    h.appendChild(fot);
    if (window.HubKort) HubKort.layout('kameror');
  }

  /* ---------- Rutor ovanpå sidan ---------- */
  function ruta(titel, cls, vidStang, krymp) {
    var stangd = false, bg = el('div', 'kp-bg'), r = el('div', 'kp ' + cls), huv = el('div', 'kp-huv'), x = el('button', 'kp-stang', '×');
    r.setAttribute('role', 'dialog'); r.setAttribute('aria-label', titel);
    x.type = 'button'; x.setAttribute('aria-label', 'Stäng');
    huv.append(el('b', null, titel), x); r.appendChild(huv); bg.appendChild(r);
    function stang() {
      if (stangd) return;
      stangd = true; document.removeEventListener('keydown', esc); if (vidStang) vidStang();
      if (krymp && window.HubVax) krymp(bg, r, function () { bg.remove(); }); else bg.remove();
    }
    function esc(e) { if (e.key === 'Escape') stang(); }
    x.addEventListener('click', stang);
    bg.addEventListener('click', function (e) { if (e.target === bg) stang(); });
    document.addEventListener('keydown', esc);
    document.body.appendChild(bg);
    return { bg: bg, r: r, stang: stang, x: x };
  }
  function visaStor(k) {
    var namn = 'webb:' + nyckel(k), f = bildram(k, true, true), d = ruta(k.namn, 'smh-kam', function () { lyssnare = null; }, function (bg, r, klart) { HubVax.stang(bg, r, f, namn, klart); }), u = el('p', 'muted small');
    d.r.append(f, u);
    lyssnare = { url: k.url, visa: function () { f.visa(); u.textContent = under(k); } };
    lyssnare.visa();
    hamtaBild(k.url);
    if (window.HubVax) HubVax.oppna(d.bg, d.r, f, namn);
    d.x.focus();
  }
  function redigera() {
    var d = ruta('Andra kameror', 'smh-kp'), rader = el('div');
    d.r.appendChild(el('p', 'muted small', 'Avmarkera Visa för att dölja en kamera utan att ta bort den. Lägg till en egen: ge den ett namn och klistra in adressen till själva bilden. På en webbsida med en kamera: högerklicka på bilden och välj Kopiera bildadress. Adressen måste börja med https://.'));
    function rad(k) {
      var r = el('div', 'wk-rad'), n = el('input', 'kp-rub'), a = el('input', 'kp-rub wk-adress'), b = el('button', 'knapp', 'Ta bort'), v = el('label', 'wk-visa'), c = el('input');
      c.type = 'checkbox'; c.checked = !k.dold; c.setAttribute('aria-label', 'Visa ' + (k.namn || 'kameran')); v.append(c, el('span', null, 'Visa'));
      n.placeholder = 'Namn'; n.maxLength = 60; n.value = k.namn; n.setAttribute('aria-label', 'Namn');
      a.placeholder = 'https://…'; a.type = 'url'; a.maxLength = 500; a.value = k.url; a.setAttribute('aria-label', 'Bildadress');
      b.type = 'button'; b.addEventListener('click', function () { r.remove(); ny.disabled = false; });
      r.append(v, n, a, b); r.las = function () { return { id: k.id, namn: n.value.trim(), url: a.value.trim(), dold: !c.checked }; };
      rader.appendChild(r); ny.disabled = rader.children.length >= MAX;
      return n;
    }
    var ny = el('button', 'knapp', 'Lägg till kamera'); ny.type = 'button';
    ny.addEventListener('click', function () { rad({ namn: '', url: '' }).focus(); });
    lista.forEach(rad);
    var status = el('p', 'smh-fel'), fot = el('div', 'kp-fot'), spara = el('button', 'knapp prim', 'Spara'), avbryt = el('button', 'knapp', 'Avbryt');
    status.setAttribute('role', 'alert'); spara.type = 'button'; avbryt.type = 'button';
    avbryt.addEventListener('click', d.stang);
    spara.addEventListener('click', function () {
      var nyLista = Array.prototype.map.call(rader.children, function (r) { return r.las(); }).filter(function (k) { return k.namn || k.url; });
      var fel = nyLista.filter(function (k) { return !k.namn || !/^https:\/\/\S+$/i.test(k.url); })[0];
      if (fel) { status.textContent = (fel.namn || 'En kamera') + ' behöver både namn och en adress som börjar med https://.'; return; }
      spara.disabled = true; status.textContent = '';
      C.api('sattWebbkameror', { lista: nyLista }).then(function (svar) {
        sattLista(svar.lista); hamtadLista = Date.now(); d.stang(); rita(); hamtaAlla();
      }, function (e) { spara.disabled = false; status.textContent = 'Kunde inte spara: ' + (e && e.message || 'okänt fel'); });
    });
    fot.append(spara, avbryt);
    d.r.append(rader, ny, status, fot);
  }

  /* Samlad info bakom kortets ikon (kortinfo.js) */
  HubKortInfo.reg(['kameror.webbkam'], function () {
    var l = synliga(), per = {};
    function lage(k) { var a = bilder[k.url] || {}, b = bilder[liten(k.url)] || {}; return (a.t || 0) > (b.t || 0) ? a : b; }
    l.forEach(function (k) { var n = kalla(k.url) || 'Okänd källa', p = per[n] = per[n] || { n: 0, fel: 0, t: 0 }, b = lage(k); p.n++; if (b.fel) p.fel++; p.t = Math.max(p.t, b.t || 0); });
    return {
      tal: [[String(l.length), 'kameror visas']].concat(lista.length > l.length ? [[String(lista.length - l.length), 'dolda']] : []),
      rader: l.map(function (k) { var b = lage(k); return [k.namn, b.fel ? 'Bilden gick inte att hämta' : b.t ? 'Bild hämtad ' + klock(b.t) : 'Inte hämtad än', b.fel ? 'obs' : '']; }),
      kallor: Object.keys(per).map(function (n) { var p = per[n]; return HubKortInfo.kalla(n, p.t, p.fel && (p.fel === p.n ? 'Svarar inte' : p.fel + ' av ' + p.n + ' bilder kom inte')); })
    };
  });

  window.HubWebbkam = {
    render: function (core, ag) {
      C = core; agare = !!ag;
      clearInterval(timer);
      if (!kort()) return;
      rita(); hamtaLista(); hamtaAlla();
      timer = setInterval(function () { if (!document.hidden && kort()) { hamtaLista(); hamtaAlla(); } }, MINUT);
    }
  };
  document.addEventListener('visibilitychange', function () { if (C && !document.hidden && kort()) hamtaAlla(); });
})();
