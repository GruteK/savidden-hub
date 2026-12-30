/* Savidden Hub – sidan för avdelningen Experiment (Niklas 2026-12-27). Bara ägaren: servern nekar andra, och sidan skickar dem till hubben.
 * Samma inloggning, meny och kortmotor som resten. Korten ritas av experiment.js, hämtningen ligger i oppnadata.js. */
(function () {
  'use strict';

  var CFG = window.HUB_CONFIG || {}, VY = 'experiment', TOKEN_KEY = 'hub:token';
  var $ = function (id) { return document.getElementById(id); };
  var token = localStorage.getItem(TOKEN_KEY);
  if (!token) { location.replace('./?till=experiment'); return; }

  /* ---------- Visningsläge (samma som hubben) ---------- */
  function pickMode() {
    var forced = localStorage.getItem('hub:mode'), w = window.innerWidth;
    if (forced === 'desktop' && w < 700) forced = 'mobile'; // datorläget får inte låsa en telefon
    if (forced === 'desktop' || forced === 'tablet' || forced === 'mobile') return forced;
    return w < 700 ? 'mobile' : w < 1200 && matchMedia('(pointer: coarse)').matches ? 'tablet' : 'desktop';
  }
  document.documentElement.dataset.mode = pickMode();
  var rt;
  window.addEventListener('resize', function () {
    document.documentElement.dataset.mode = pickMode();
    clearTimeout(rt); rt = setTimeout(rita, 200);
  });

  function api(action, params) {
    return HubLaddar.folj(fetch(CFG.apiUrl, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: action, params: params || {}, token: token }), redirect: 'follow', credentials: 'omit'
    }).then(function (r) { return r.json(); }), action).then(function (res) {
      if (res.ok) return res.data;
      // "Fel nyckel" kommer från launcherns väg: hubbens kod är äldre än sidan. Det säger inget om inloggningen, så ingen loggas ut (2026-12-29).
      if (res.status === 401 && res.error === 'Fel nyckel') throw new Error('Hubben håller på att uppdateras. Försök igen om några minuter.');
      if (res.status === 401) { HubOppnaData.glom(); localStorage.removeItem(TOKEN_KEY); location.replace('./?till=experiment'); }
      var e = new Error(res.error || 'Fel från servern'); e.status = res.status; throw e;
    });
  }

  /* ---------- Det korten behöver, som core i app.js ---------- */
  var NF = {}, klocka = new Intl.DateTimeFormat('sv-SE', { hour: '2-digit', minute: '2-digit' });
  function nf(d) { return NF[d] || (NF[d] = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: d, maximumFractionDigits: d })); }
  var core = {
    api: api, nf: nf,
    hhmm: function (t) { return klocka.format(new Date(t)); },
    kwh: function (v, d) { return v == null ? '–' : nf(d == null ? 1 : d).format(v) + ' kWh'; },
    el: function (tag, cls, text) {
      var e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    }
  };

  var agare = false;
  function rita() {
    if (!agare) return;
    HubExperiment.render(core);
    HubKort.layout(VY);
    $('ts-nu').textContent = HubKort.textSidaNu(VY) + ' %';
  }
  function visa() {
    if (agare) return;
    agare = true;
    $('app').hidden = false;
    HubAvdelningar.visaAgare(true);
    if (window.HubAppen) HubAppen.agare(true);
    rita();
  }
  function meddela(t) { $('exp-meddelande').hidden = !t; $('exp-meddelande').textContent = t || ''; }

  /* ---------- Meny ---------- */
  $('mer').addEventListener('click', function () { var ut = !$('side').classList.contains('ikon-ut'); $('side').classList.toggle('ikon-ut', ut); $('mer').setAttribute('aria-expanded', String(ut)); });
  $('avd-knapp').addEventListener('click', function (e) { e.stopPropagation(); var g = $('avd-knapp').parentElement, ut = !g.classList.contains('oppen'); g.classList.toggle('oppen', ut); $('avd-knapp').setAttribute('aria-expanded', String(ut)); });
  document.addEventListener('click', function (e) { if (!e.target.closest('.avdgrupp')) $('avd-knapp').parentElement.classList.remove('oppen'); });
  HubKort.init(VY, document.querySelector('main .view[data-view="' + VY + '"]'));
  HubKort.onAndrad(rita);
  $('ts-minus').addEventListener('click', function () { HubKort.textSida(VY, -1); });
  $('ts-plus').addEventListener('click', function () { HubKort.textSida(VY, 1); });
  HubLayout.start(api);
  HubTema.start(api);
  $('layout-knapp').addEventListener('click', function () { HubLayout.oppna(VY); });
  $('uppdatera').addEventListener('click', function () { HubOppnaData.glom(); rita(); });
  $('page-date').textContent = new Date().toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, function (b) { return b.toUpperCase(); });

  /* ---------- Start: ägaren från förra svaret ser sidan direkt, servern avgör ---------- */
  if (localStorage.getItem('hub:agare') === '1') visa();
  api('me').then(function (me) {
    localStorage.setItem('hub:agare', me && me.owner ? '1' : '0');
    if (me && me.owner) { visa(); HubTema.kolla(me.tema); return; }
    HubOppnaData.glom();
    location.replace('./');
  }).catch(function (e) { if (!agare) { $('app').hidden = false; meddela(e.message); } });
})();
