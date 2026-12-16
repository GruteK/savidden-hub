// Inställningar: användare och nycklar (bara ägaren). Servern kontrollerar allt; sidan visar bara.
// Nycklar skickas bara till servern och visas aldrig, bara om de är satta och deras sista 4 tecken.
(function () {
  'use strict';
  var C = null;
  function $(id) { return document.getElementById(id); }

  function fel(msg) { $('adm-fel').hidden = !msg; $('adm-fel').textContent = msg || ''; }

  function setUnlocked(on) {
    $('adm-unlock').hidden = on;
    $('adm-status').textContent = on
      ? 'Ändringar är upplåsta i 10 minuter på den här enheten.'
      : 'Bekräfta ditt lösenord för att ändra något. Det gäller i 10 minuter på den här enheten.';
    document.querySelectorAll('[data-view="installningar"] .krav-las').forEach(function (b) { b.disabled = !on; });
    $('adm-user-form').querySelector('button').disabled = !on;
  }

  function knapp(text, cls, onClick) {
    var b = C.el('button', 'knapp krav-las' + (cls ? ' ' + cls : ''), text);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  function run(action, params) {
    fel('');
    return C.api(action, params).then(render).catch(function (e) {
      if (/Bekräfta ditt lösenord/.test(e.message)) setUnlocked(false);
      fel(e.message);
    });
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
        run('adminSetKey', { key: k.key, value: v });
      }));
      if (k.generate) {
        td.appendChild(knapp('Generera ny', null, function () {
          if (confirmText('Skapa en ny ' + k.key + '? Tryck sedan Koppla telefonerna under Launcher.')) run('adminSetKey', { key: k.key, generate: true });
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
    setUnlocked(d.unlocked);
    loadLog();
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
    $('adm-unlock').addEventListener('submit', function (e) {
      e.preventDefault();
      var pw = $('adm-unlock-pw').value;
      $('adm-unlock-pw').value = '';
      fel('');
      C.api('adminUnlock', { password: pw }).then(function () { return C.api('adminOverview'); })
        .then(render).catch(function (err) { fel(err.message); });
    });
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
