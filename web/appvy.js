/* Förhandsvisningen av Savidden-appen i Mobilkontroll (Niklas 2026-12-27). Körs inne i ramen (appvisning.js) och gör ingenting annars.
 *
 * Sidan får appens namn, så att appen.js ritar precis som i telefonen, och ett eget localStorage i minnet. Det börjar som en
 * kopia av webbläsarens, så att inloggning och hämtad data finns från start, men inget skrivs tillbaka: datorns kort, tema och
 * inloggning kan inte ändras härifrån. Kortens platser och val i förhandsvisningen sparas för sig, i nyckeln hub:appvy.
 * Laddas i <head> före appen.js, på alla sidor som appen visar. */
(function () {
  'use strict';
  var ram = null;
  try { ram = window.frameElement; } catch (e) { /* ramen ligger på en annan webbplats */ }
  if (!ram || ram.id !== 'av-ram') return;

  var EGET = 'hub:appvy', EGNA = /^hub:(kort|app:|layout:|mode$)/, riktigt = window.localStorage;
  function Lager() {}
  Object.defineProperties(Lager.prototype, {
    getItem: { value: function (k) { return Object.prototype.hasOwnProperty.call(this, k) ? this[k] : null; } },
    setItem: { value: function (k, v) { this[k] = String(v); spara(k); } },
    removeItem: { value: function (k) { delete this[k]; spara(k); } },
    clear: { value: function () { Object.keys(this).forEach(function (k) { this.removeItem(k); }, this); } },
    key: { value: function (i) { var k = Object.keys(this)[i]; return k == null ? null : k; } },
    length: { get: function () { return Object.keys(this).length; } }
  });
  var lager = new Lager();
  function spara(k) {
    if (!EGNA.test(k)) return;
    var ut = {};
    Object.keys(lager).forEach(function (n) { if (EGNA.test(n)) ut[n] = lager[n]; });
    try { riktigt.setItem(EGET, JSON.stringify(ut)); } catch (e) { /* fullt: gäller tills sidan laddas om */ }
    if (k === 'hub:app:val') ram.dispatchEvent(new CustomEvent('appvy-val'));   // standarden kom från hubben: saviddensida.js visar den
  }
  Object.keys(riktigt).forEach(function (k) { if (!EGNA.test(k) && k !== EGET) lager[k] = riktigt.getItem(k); });
  try { Object.assign(lager, JSON.parse(riktigt.getItem(EGET) || '{}')); } catch (e) { /* trasigt: börja om */ }
  Object.defineProperty(window, 'localStorage', { value: lager });
  // Byts temat eller inloggningen i hubben följer förhandsvisningen med. Lyssnar före tema.js, som läser lagret.
  window.addEventListener('storage', function (e) {
    if (e.storageArea !== riktigt || !e.key || EGNA.test(e.key) || e.key === EGET) return;
    if (e.newValue == null) delete lager[e.key]; else lager[e.key] = e.newValue;
  });

  var ua = 'Mozilla/5.0 (Linux; Android 16; förhandsvisning Build/1; wv) SaviddenApp/1 text/' + (ram.dataset.text || 1);
  Object.defineProperty(navigator, 'userAgent', { get: function () { return ua; } });
  document.documentElement.classList.add('appvy');

  function sag(text) { ram.dispatchEvent(new CustomEvent('appvy', { detail: text })); }
  var mapp = new URL('./', location.href).href;
  window.addEventListener('click', function (e) {
    var m = e.target.closest && e.target.closest('a[href], #logout');
    if (!m) return;
    if (m.id === 'logout') {   // samma inloggning som hubben: den skulle också loggas ut
      e.preventDefault(); e.stopImmediatePropagation();
      sag('Logga ut är avstängt här, det skulle logga ut hubben också.');
    } else if (m.protocol === 'savidden:') {
      e.preventDefault(); e.stopImmediatePropagation();
      sag('Appens inställningar (notiser, brandlarm och lås) finns bara i telefonen.');
    } else if (m.href.indexOf(mapp) !== 0) { m.target = '_blank'; m.rel = 'noopener'; }   // öppnas utanför appen, som i telefonen
  }, true);
})();
