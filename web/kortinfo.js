/* Samlad info om ett kort (Niklas 2027-01-01): ett tryck på ikonen till vänster om rubriken öppnar en liten ruta med läget för
 * ämnet, till exempel hur många enheter som är uppkopplade och igång, vad de drar och om kopplingen till Smart Life svarar.
 * Modulen som äger uppgifterna lämnar dem med reg(['flik.kort', …], fn). fn läser bara det som redan är hämtat, inga nya anrop, och svarar
 *   { tal: [[värde, text, ton]], rader: [[text, värde, ton]], kallor: [kalla(…)] }   ton: '', 'bra', 'obs' eller 'fel'
 * Filen måste ligga före modulerna och kort.js. Ikonen blir en knapp bara på kort som är anmälda här. */
(function () {
  'use strict';
  var REG = {}, oppen = null;
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function nar(t) {
    var d = new Date(t), nu = new Date(), dagar = Math.round((new Date(nu.toDateString()) - new Date(d.toDateString())) / 864e5), kl = d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
    return dagar <= 0 ? kl : dagar === 1 ? 'i går ' + kl : d.toLocaleDateString('sv-SE', { day: 'numeric', month: 'long' }) + ' ' + kl;
  }
  /** En koppling. t: när uppgifterna hämtades, fel: text när den inte svarar, max: hur gamla de får vara (ms, 30 min) innan det sägs. */
  function kalla(namn, t, fel, max) {
    if (fel) return { namn: namn, ton: 'fel', text: String(fel).replace(/\.$/, '') + (t ? '. Visar uppgifter från ' + nar(t) : '') };
    if (!t) return { namn: namn, ton: '', text: 'Inte hämtat än' };
    return Date.now() - t > (max || 30 * 60000) ? { namn: namn, ton: 'obs', text: 'Senast hämtat ' + nar(t) } : { namn: namn, ton: 'bra', text: 'Svarar, hämtat ' + nar(t) };
  }
  function rita(m) {
    var ut = [];
    if (m.tal && m.tal.length) {
      var t = el('div', 'ki-tal');
      m.tal.forEach(function (x) { var d = el('div', x[2] ? 'ki-' + x[2] : ''); d.append(el('b', null, x[0]), el('span', null, x[1])); t.appendChild(d); });
      ut.push(t);
    }
    var rader = (m.rader || []).filter(Boolean);
    if (rader.length) {
      var l = el('dl', 'ki-rader');
      rader.forEach(function (x) { var d = el('div'); d.append(el('dt', null, x[0]), el('dd', x[2] ? 'ki-' + x[2] : '', x[1])); l.appendChild(d); });
      ut.push(l);
    }
    var k = (m.kallor || []).filter(Boolean);
    if (k.length) {
      var u = el('ul', 'ki-kallor');
      k.forEach(function (x) { var li = el('li', x.ton ? 'ki-' + x.ton : ''), s = el('span', null, x.text); li.append(el('i'), el('b', null, x.namn), s); u.appendChild(li); });
      ut.push(el('div', 'kp-etikett ki-rub', k.length === 1 ? 'Koppling' : 'Kopplingar'), u);
    }
    return ut;
  }
  function oppna(k, ikon) {
    if (oppen) return;
    var fn = REG[k.dataset.hem + '.' + k.dataset.id.split('.').pop()], forra = '';
    if (!fn) return;
    var rub = k.querySelector('.kort-rub').textContent, innan = document.activeElement;
    var bg = el('div', 'kp-bg ki-bg'), ruta = el('div', 'kp ki'), huv = el('div', 'kp-huv'), namn = el('div', 'ki-namn'), x = el('button', 'kp-stang', '×'), kropp = el('div', 'ki-kropp');
    namn.innerHTML = ikon; namn.appendChild(el('b', null, rub));
    x.type = 'button'; x.setAttribute('aria-label', 'Stäng');
    ruta.setAttribute('role', 'dialog'); ruta.setAttribute('aria-modal', 'true'); ruta.setAttribute('aria-label', 'Samlad info om ' + rub);
    huv.append(namn, x); ruta.append(huv, kropp); bg.appendChild(ruta);
    function fyll() {
      var m = null;
      try { m = fn(k); } catch (e) { console.warn('Kortinfo:', e); }
      var nu = JSON.stringify(m);
      if (nu === forra) return;
      forra = nu;
      var barn = m ? rita(m) : [];
      kropp.replaceChildren.apply(kropp, barn.length ? barn : [el('p', 'dov', 'Uppgifterna är inte hämtade än.')]);
      if (bg.isConnected) plats();
    }
    /** På dator intill kortets ikon, på små skärmar mitt på som de andra rutorna. */
    function plats() {
      var fri = innerWidth >= 760;
      bg.classList.toggle('ki-vid', fri);
      if (!fri) { ruta.style.left = ruta.style.top = ''; return; }
      var r = k.getBoundingClientRect();
      ruta.style.left = Math.max(16, Math.min(r.left + 12, innerWidth - ruta.offsetWidth - 16)) + 'px';
      ruta.style.top = Math.max(16, Math.min(r.top + 56, innerHeight - ruta.offsetHeight - 16)) + 'px';
    }
    function tangent(e) {
      if (e.key === 'Escape') { e.stopPropagation(); stang(); }
      else if (e.key === 'Tab') { e.preventDefault(); x.focus(); }   // krysset är rutans enda knapp
    }
    function stang() {
      clearInterval(timer); bg.remove(); oppen = null;
      document.removeEventListener('keydown', tangent, true); window.removeEventListener('resize', plats);
      if (innan && innan.isConnected) innan.focus({ preventScroll: true });
    }
    x.addEventListener('click', stang);
    bg.addEventListener('click', function (e) { if (e.target === bg) stang(); });
    document.addEventListener('keydown', tangent, true); window.addEventListener('resize', plats);
    fyll(); document.body.appendChild(bg); plats();
    var timer = setInterval(function () { if (!document.hidden) fyll(); }, 3000);   // det kortet hämtar medan rutan är öppen kommer med
    oppen = { stang: stang };
    x.focus({ preventScroll: true });
  }

  window.HubKortInfo = {
    reg: function (namn, fn) { namn.forEach(function (n) { REG[n] = fn; }); },
    har: function (vy, id) { return !!REG[vy + '.' + id]; },
    kalla: kalla, nar: nar, oppna: oppna,
    stang: function () { if (oppen) oppen.stang(); }
  };
})();
