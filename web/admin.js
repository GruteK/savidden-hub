// Inställningar: användare och nycklar (bara ägaren). Servern kontrollerar allt; sidan visar bara.
// Nycklar skickas bara till servern och visas aldrig, bara om de är satta och deras sista 4 tecken.
(function () {
  'use strict';
  var C = null;
  function $(id) { return document.getElementById(id); }

  function fel(msg) { $('adm-fel').hidden = !msg; $('adm-fel').textContent = msg || ''; }

  function knapp(text, cls, onClick) {
    var b = C.el('button', 'knapp krav-las' + (cls ? ' ' + cls : ''), text);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  function run(action, params) {
    fel('');
    return C.api(action, params).then(function (d) {
      if (window.HubOppnaData && (action === 'adminSetKey' || action === 'adminSetSetting')) window.HubOppnaData.glom();
      return render(d);
    }).catch(function (e) {
      fel(e.message);
    });
  }

  /* Firebases två filer (brandlarmet): filen hamnar på rätt rad av sig själv, och ett fel säger vad som är fel utan att visa innehållet. */
  function firebase(text) {
    var o = null, key = '', app = 'se.grutek.savidden';
    text = String(text).replace(/^\uFEFF/, '').trim();
    try { o = JSON.parse(text); } catch (e) { /* förklaras nedan */ }
    if (!o || typeof o !== 'object') {
      fel('Hela filen kom inte med (' + text.length + ' tecken' + (text.charAt(0) === '{' ? '' : ', början saknas') + (text.slice(-1) === '}' ? '' : ', slutet saknas') + '). Använd knappen Välj fil i stället.');
      return;
    }
    if (o.type === 'service_account' && o.private_key && o.client_email && o.project_id) key = 'FIREBASE_NYCKEL';
    else if (o.project_info && o.client) {
      if (!JSON.stringify(o.client).includes('"' + app + '"')) { fel('Google-services.json gäller en annan app. Lägg till en Android-app med paketnamnet ' + app + ' i Firebase och hämta filen igen.'); return; }
      key = 'FIREBASE_APP';
    }
    if (!key) { fel('Det här är inte någon av Firebases två filer'); return; }
    run('adminSetKey', { key: key, value: JSON.stringify(o) });
  }

  function render(d) {
    var head = C.el('tr');
    ['Namn', 'Enheter', ''].forEach(function (t) { head.appendChild(C.el('th', null, t)); });
    var rows = [head];
    d.users.forEach(function (u) {
      var tr = C.el('tr');
      tr.appendChild(C.el('td', null, u.name + (u.owner ? ' (ägare)' : '') + (u.name === d.me ? ' – du' : '')));
      tr.appendChild(C.el('td', null, String(u.devices)));
      var cell = C.el('td'), td = C.el('div', 'adm-knappar');
      cell.appendChild(td);
      td.appendChild(knapp('Logga ut', null, function () {
        if (confirmText('Logga ut alla enheter för ' + u.name + '?')) run('adminLogoutUser', { name: u.name });
      }));
      if (!u.owner) {
        td.appendChild(knapp('Ta bort', 'fara', function () {
          if (confirmText('Ta bort ' + u.name + '? Personen loggas ut direkt.')) run('adminDeleteUser', { name: u.name });
        }));
      }
      tr.appendChild(cell);
      rows.push(tr);
    });
    C.fill('adm-users', rows);

    var kh = C.el('tr');
    ['Nyckel', 'Nu', ''].forEach(function (t) { kh.appendChild(C.el('th', null, t)); });
    var krows = [kh];
    d.keys.forEach(function (k) {
      var tr = C.el('tr');
      var namn = C.el('td');
      namn.appendChild(C.el('div', null, k.label));
      namn.appendChild(C.el('div', 'muted small', k.key));
      tr.appendChild(namn);
      tr.appendChild(C.el('td', k.set ? null : (k.required ? 'bad' : 'muted'), k.set ? (k.hint || 'satt') : (k.required ? 'saknas' : '–')));
      var cell = C.el('td'), td = C.el('div', 'adm-knappar');
      cell.appendChild(td);
      var inp = C.el('input', 'krav-las');
      inp.type = k.secret ? 'password' : 'text';
      inp.autocomplete = 'off';
      inp.placeholder = k.set ? 'Nytt värde' : 'Klistra in';
      inp.spellcheck = false;
      td.appendChild(inp);
      td.appendChild(knapp('Spara', null, function () {
        if (!inp.value.trim()) { fel('Klistra in ett värde först'); return; }
        var v = inp.value; inp.value = '';
        if (/^FIREBASE_/.test(k.key)) firebase(v); else run('adminSetKey', { key: k.key, value: v });
      }));
      if (/^FIREBASE_/.test(k.key)) {
        var fil = C.el('input');
        fil.type = 'file'; fil.accept = '.json,application/json'; fil.hidden = true;
        fil.addEventListener('change', function () {
          var f = fil.files[0]; fil.value = '';
          if (f) f.text().then(firebase, function () { fel('Filen gick inte att läsa'); });
        });
        td.appendChild(fil);
        td.appendChild(knapp('Välj fil', null, function () { fil.click(); }));
      }
      if (k.generate) {
        td.appendChild(knapp('Generera ny', null, function () {
          if (confirmText('Skapa en ny ' + k.key + '? Tryck sedan Skicka ny nyckel till telefonerna i Mobilkontroll, längst ner i Bygge och backend.')) run('adminSetKey', { key: k.key, generate: true });
        }));
      }
      if (k.set && !k.required) {
        td.appendChild(knapp('Ta bort', 'fara', function () {
          if (confirmText('Ta bort ' + k.key + '?')) run('adminSetKey', { key: k.key, value: '' });
        }));
      }
      tr.appendChild(cell);
      krows.push(tr);
    });
    C.fill('adm-keys', krows);
    renderSettings(d.settings || []);
    renderDesign();
    loadLog();
  }

  /* ---------- Synk, larm, mobiler, ekonomi (servern) ---------- */
  function renderSettings(list) {
    var nodes = [], group = null;
    list.forEach(function (st) {
      if (st.group !== group) { group = st.group; nodes.push(C.el('h3', 'adm-grupp', group)); }
      var rad = C.el('div', 'adm-inst');
      rad.appendChild(C.el('label', null, st.label));
      var ctl = C.el('div', 'adm-knappar'), inp;
      if (st.json) {
        inp = C.el('textarea', 'adm-json');
        inp.rows = 4; inp.spellcheck = false;
        try { inp.value = st.value ? JSON.stringify(JSON.parse(st.value), null, 2) : ''; } catch (e) { inp.value = st.value || ''; }
        inp.placeholder = '{ "gemensam": "...", "personer": [ ... ] }';
      } else if (st.options) {
        inp = C.el('select');
        st.options.forEach(function (o) {
          var op = C.el('option', null, o + ' ' + st.unit + (o === st.dflt ? ' (standard)' : ''));
          op.value = String(o);
          inp.appendChild(op);
        });
        inp.value = String(st.value || st.dflt);
      } else {
        inp = C.el('input');
        inp.type = 'number'; inp.min = st.min; inp.max = st.max; inp.step = 1;
        inp.value = st.value == null ? '' : st.value;
        inp.placeholder = String(st.dflt);
        inp.title = 'Standard: ' + st.dflt + ' ' + st.unit;
      }
      ctl.appendChild(inp);
      if (!st.json && !st.options) ctl.appendChild(C.el('span', 'muted small', st.unit));
      ctl.appendChild(knapp('Spara', null, function () {
        var v = inp.value.trim();
        run('adminSetSetting', { key: st.key, value: v === '' ? '' : (st.json ? v : Number(v)) }).then(function () {
          if (!$('adm-fel').textContent) fel('');
        });
      }));
      rad.appendChild(ctl);
      nodes.push(rad);
    });
    C.fill('adm-settings', nodes);
  }

  /* ---------- Design (bara den här enheten) ---------- */
  function renderDesign() {
    var nodes = [];
    var rad = C.el('div', 'adm-inst');
    rad.appendChild(C.el('label', null, 'Visningsläge'));
    var sel = C.el('select');
    [['', 'Automatiskt'], ['desktop', 'Dator'], ['tablet', 'Surfplatta'], ['mobile', 'Mobil']].forEach(function (o) {
      var op = C.el('option', null, o[1]); op.value = o[0]; sel.appendChild(op);
    });
    sel.value = localStorage.getItem('hub:mode') || '';
    sel.addEventListener('change', function () {
      if (sel.value) localStorage.setItem('hub:mode', sel.value); else localStorage.removeItem('hub:mode');
      window.dispatchEvent(new Event('resize'));
    });
    var c1 = C.el('div', 'adm-knappar'); c1.appendChild(sel); rad.appendChild(c1);
    nodes.push(rad);

    var rad2 = C.el('div', 'adm-inst');
    rad2.appendChild(C.el('label', null, 'Kortens placering och textstorlek på alla flikar'));
    var c2 = C.el('div', 'adm-knappar');
    var b = C.el('button', 'knapp', 'Återställ allt');
    b.type = 'button';
    b.addEventListener('click', function () {
      if (!confirmText('Återställa kort och textstorlek på alla flikar på den här enheten?')) return;
      document.querySelectorAll('main .view.rut').forEach(function (v) { if (window.HubKort) window.HubKort.aterstall(v.dataset.view); });
      fel('');
    });
    c2.appendChild(b); rad2.appendChild(c2);
    nodes.push(rad2);
    nodes.push(C.el('p', 'muted small', 'Kortens storlek och ordning ändrar du med Layout uppe till höger på varje flik.'));
    C.fill('adm-design-body', nodes);
  }

  // Ett eget bekräftelsefält i stället för window.confirm (blockerar inte sidan)
  var pending = null;
  function confirmText(msg) {
    if (pending === msg) { pending = null; fel(''); return true; }
    pending = msg;
    fel(msg + ' Tryck igen för att bekräfta.');
    setTimeout(function () { if (pending === msg) { pending = null; } }, 8000);
    return false;
  }

  function loadLog() {
    C.api('adminLog').then(function (rows) {
      var head = C.el('tr');
      ['Tid', 'Vad', 'Händelse'].forEach(function (t) { head.appendChild(C.el('th', null, t)); });
      C.fill('adm-log', [head].concat(rows.map(function (r) {
        var tr = C.el('tr');
        tr.appendChild(C.el('td', null, new Date(r.at).toLocaleString('sv-SE')));
        tr.appendChild(C.el('td', null, r.job + ' ' + r.status));
        tr.appendChild(C.el('td', null, r.text));
        return tr;
      })));
    }).catch(function () {});
  }

  var bound = false;
  function bind() {
    if (bound) return;
    bound = true;
    $('adm-user-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var name = $('adm-user-name').value.trim(), pw = $('adm-user-pw').value;
      $('adm-user-pw').value = '';
      run('adminSetUser', { name: name, password: pw }).then(function () { $('adm-user-name').value = ''; });
    });
  }

  window.HubAdmin = {
    load: function (core) {
      C = core;
      bind();
      fel('');
      C.api('adminOverview').then(render).catch(function (e) { fel(e.message); });
    }
  };
})();
