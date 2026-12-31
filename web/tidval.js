/**
 * Klockslag i hubbens egen design i stället för webbläsarens lista (Niklas 2026-12-31). Följer temat, visar alltid 24 timmar.
 *   var f = window.HubTid.bygg('Klockslag', '23:00');  f.falt = det som läggs in på sidan, f.input.value = 'hh:mm'
 * Går att skriva i (2130, 21.30 och 9:5 går också), välja i listan eller stega med pil upp och ner, fem minuter i taget.
 * Listan är en popover, så den ligger ovanpå även i en dialogruta och stängs med Esc eller ett tryck utanför. Händelsen "input" kommer vid varje val.
 */
(function () {
  'use strict';
  var nr = 0;
  function tva(n) { return (n < 10 ? '0' : '') + n; }
  /** 'hh:mm' ur det som skrivits, '' när det inte är ett klockslag. */
  function las(t) {
    var m = /^\s*(\d{1,2})(?:[:. ]?(\d{1,2}))?\s*$/.exec(t || '');
    if (/^\s*\d{3}\s*$/.test(t || '')) m = /^\s*(\d)(\d\d)\s*$/.exec(t);   // 930 = 9:30
    return m && +m[1] < 24 && +(m[2] || 0) < 60 ? tva(+m[1]) + ':' + tva(+(m[2] || 0)) : '';
  }

  function bygg(namn, varde) {
    var falt = document.createElement('span'), input = document.createElement('input'), oppna = document.createElement('button'), lista = document.createElement('div');
    var spalter = [['Timme', 24], ['Minut', 60]].map(function (s, i) {
      var ul = document.createElement('div');
      ul.className = 'tv-spalt'; ul.setAttribute('role', 'listbox'); ul.setAttribute('aria-label', s[0]);
      for (var n = 0; n < s[1]; n++) {
        var b = document.createElement('button');
        b.type = 'button'; b.textContent = tva(n); b.tabIndex = -1; b.setAttribute('role', 'option');
        ul.appendChild(b);
      }
      ul.addEventListener('click', function (e) {
        if (!e.target.closest('button')) return;
        var d = (las(input.value) || '00:00').split(':');
        d[i] = e.target.closest('button').textContent;
        satt(d.join(':'));
        if (i) { lista.hidePopover(); input.focus(); }   // minuten väljs sist
      });
      ul.addEventListener('keydown', function (e) {
        var pil = { ArrowDown: 1, ArrowUp: -1 }[e.key], alla = ul.children, har = [].indexOf.call(alla, document.activeElement);
        if (pil) alla[(har + pil + alla.length) % alla.length].focus();
        else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') fokus(spalter[1 - i]);
        else return;
        e.preventDefault();
      });
      return ul;
    });
    function fokus(ul) { (ul.querySelector('[aria-selected="true"]') || ul.firstChild).focus(); }
    function marka(rulla) {
      var d = (las(input.value) || ':').split(':');
      spalter.forEach(function (ul, i) {
        [].forEach.call(ul.children, function (b) {
          var ja = b.textContent === d[i];
          b.setAttribute('aria-selected', String(ja)); b.tabIndex = ja ? 0 : -1;
          if (ja && rulla) ul.scrollTop = b.offsetTop - (ul.clientHeight - b.offsetHeight) / 2;
        });
      });
    }
    function satt(v) { input.value = v; marka(false); input.dispatchEvent(new Event('input', { bubbles: true })); }
    function visa() { if (!lista.matches(':popover-open')) lista.showPopover(); }

    falt.className = 'tv'; lista.className = 'tv-lista'; lista.id = 'tv-' + (++nr); lista.popover = 'auto';
    lista.append(spalter[0], spalter[1]);
    input.type = 'text'; input.inputMode = 'numeric'; input.maxLength = 5; input.autocomplete = 'off'; input.value = varde; input.setAttribute('aria-label', namn);
    oppna.type = 'button'; oppna.setAttribute('aria-label', 'Välj klockslag i en lista'); oppna.popoverTargetElement = lista;
    oppna.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>';
    input.addEventListener('click', visa);
    input.addEventListener('input', function () { marka(true); });
    input.addEventListener('blur', function () { var v = las(input.value); if (v && v !== input.value) satt(v); });
    input.addEventListener('keydown', function (e) {
      var pil = { ArrowDown: -5, ArrowUp: 5 }[e.key], v = las(input.value);
      if (e.key === 'Enter' && v) return satt(v);   // rutan skickas efteråt som vanligt
      if (!pil || !v) return;
      e.preventDefault();
      var m = (+v.slice(0, 2) * 60 + +v.slice(3) + pil + 1440) % 1440;
      satt(tva(Math.floor(m / 60)) + ':' + tva(m % 60)); marka(true);
    });
    lista.addEventListener('toggle', function (e) {
      if (e.newState !== 'open') return;
      var r = falt.getBoundingClientRect(), h = lista.offsetHeight, ned = r.bottom + 6 + h <= innerHeight - 8;
      lista.style.left = Math.max(8, Math.min(r.right - lista.offsetWidth, innerWidth - lista.offsetWidth - 8)) + 'px';
      lista.style.top = Math.max(8, ned ? r.bottom + 6 : r.top - 6 - h) + 'px';
      marka(true);
      if (document.activeElement === oppna) fokus(spalter[0]);
    });
    falt.append(input, oppna, lista);
    return { falt: falt, input: input };
  }
  window.HubTid = { bygg: bygg, las: las };
})();
