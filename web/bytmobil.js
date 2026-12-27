/* Byt till ny telefon (Niklas 2026-12-27): en guide i Mobilkontroll, från första uppstarten till att hemskärmarna är på plats.
 * Bygger på det som redan finns: Nya enheter, säkerhetskopiorna, Fjärrhjälps applista och uppdragstypen adb. Inget tas bort från den gamla.
 * Bytet minns vilken telefon det började med och vilka som då redan fanns. Bara en telefon som kommit till sedan dess kan bli den nya,
 * och bara den gamla telefonens egna kopior visas, så att en kopia inte hamnar på någon annans telefon. */
(function () {
  'use strict';
  var NYCKEL = 'hub:byt', GK = 'se.grutek.launcher', HJ = 'se.grutek.hjalp';
  var K = null, C = null, S = null, dlg = null, kropp = null, not = null, timer = null;
  var listor = {}, hamtar = {}, bort = {}, klara = {}, kor = null, korNr = 0, olast = false, kommando = '', kommandoTid = 0, oppna = {}, varKlar = {}, appSvar = '', arbetar = false;

  function las() { try { S = JSON.parse(localStorage.getItem(NYCKEL) || 'null'); } catch (e) { S = null; } }
  function spara() { try { if (S) localStorage.setItem(NYCKEL, JSON.stringify(S)); else localStorage.removeItem(NYCKEL); } catch (e) { /* fullt */ } }
  function sag(t, fel) { not.textContent = t || ''; not.className = 'small ' + (fel ? 'bad' : 'muted'); }
  function lika(a, b) { return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase(); }
  function tel(id) { return K.D().phones.filter(function (p) { return p.id === id; })[0] || null; }
  function hj(id) { return (K.HJ() || []).filter(function (e) { return e.id === id; })[0] || null; }
  function kopior() { return K.D().backups.filter(function (b) { return b.deviceId === S.fran; }); }
  /* Den nya telefonen: har kommit till sedan bytet började, eller har aldrig sparat någon kopia (kopplad strax innan). */
  function nyaTel() {
    return K.D().phones.filter(function (p) {
      return p.id !== S.fran && !p.sekundar && !p.franko && (S.kanda.indexOf(p.id) < 0 || !K.D().backups.some(function (b) { return b.deviceId === p.id; }));
    });
  }
  function nyHj() {
    var p = tel(S.till);
    return (K.HJ() || []).filter(function (e) { return e.id !== S.franHj && e.grupp !== 'ronny' && S.kandaHj.indexOf(e.id) < 0 && (!p || lika(e.modell, p.model)); });
  }
  function tillHj() { var e = nyHj().filter(function (x) { return x.status === 'godkand'; }); return e.length === 1 ? e[0] : null; }

  function borja(p) {
    var e = K.hjalpEnhet(p);
    S = { fran: p.id, franHj: e && e !== 'flera' ? e.id : '', kanda: K.D().phones.map(function (x) { return x.id; }), kandaHj: (K.HJ() || []).filter(function (x) { return x.status === 'godkand'; }).map(function (x) { return x.id; }), till: '' };
    listor = {}; bort = {}; klara = {}; oppna = {}; kommando = ''; appSvar = '';
    spara(); rita();
  }

  /* ---------- Kommandot för datorn ---------- */
  /* Bygget enligt den gamla telefonens kanal och spärr. Aldrig äldre än det som tog kopian, om det går. */
  function bygge() {
    var d = K.D(), p = tel(S.fran), tak = (p.update || d.policy || {}).maxVersionCode || Infinity;
    var alla = d.versions.map(function (v) { return v.versionCode; }).filter(function (k) { return k <= tak; });
    var mal = p.channel === 'stabil' && d.stable && alla.indexOf(d.stable) >= 0 ? d.stable : alla[0] || 0;
    return alla.indexOf(p.versionCode) >= 0 ? Math.max(mal, p.versionCode) : mal;
  }
  /* Klistras in i PowerShell. Android lägger annars in den gamla telefonens data ur Googles säkerhetskopia när en app installeras, även med
   * dess enhets-id och nycklar, och då tror hubben att den nya är den gamla. Därför töms en app som just lagts in, men aldrig en som redan fanns. */
  function skript(l, h) {
    return ["& {",
      "$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'",
      "[Net.ServicePointManager]::SecurityProtocol = 'Tls12'",
      "$mapp = Join-Path ([IO.Path]::GetTempPath()) 'ny-telefon'; New-Item -ItemType Directory -Force $mapp | Out-Null",
      "function Hamta($url, $sha, $namn) {",
      "  $fil = Join-Path $mapp $namn; Invoke-WebRequest -UseBasicParsing $url -OutFile $fil",
      "  if ($sha -and (Get-FileHash $fil -Algorithm SHA256).Hash -ne $sha) { throw \"$namn är inte rätt fil\" }",
      "  $fil",
      "}",
      "$launcher = Hamta '" + l.url + "' '" + l.sha256 + "' 'launcher.apk'",
      "$hjalp = Hamta '" + h.url + "' '" + h.sha256 + "' 'fjarrhjalp.apk'",
      "$adb = (Get-Command adb -ErrorAction SilentlyContinue).Source",
      "if (-not $adb) { $adb = @('C:\\Android\\sdk\\platform-tools\\adb.exe', (Join-Path $mapp 'platform-tools\\adb.exe')) | Where-Object { Test-Path $_ } | Select-Object -First 1 }",
      "if (-not $adb) {",
      "  Write-Host 'Hämtar Googles adb...'",
      "  Expand-Archive -Force (Hamta 'https://dl.google.com/android/repository/platform-tools-latest-windows.zip' '' 'adb.zip') $mapp",
      "  $adb = Join-Path $mapp 'platform-tools\\adb.exe'",
      "}",
      "while ($true) {",
      "  $rader = @(& $adb devices | Select-Object -Skip 1 | Where-Object { $_ -match '\\S' -and $_ -notmatch ':|_adb-tls' })",
      "  $klara = @($rader | Where-Object { $_ -match '\\tdevice$' })",
      "  if ($rader.Count -eq 1 -and $klara.Count -eq 1) { break }",
      "  if ($rader.Count -gt 1) { Read-Host 'Flera enheter sitter i datorn. Dra ur alla utom den nya telefonen och tryck Enter' | Out-Null }",
      "  elseif ($rader.Count) { Read-Host 'Tryck Tillåt på telefonen och sedan Enter här' | Out-Null }",
      "  else { Read-Host 'Ingen telefon syns. Slå på USB-felsökning, sätt i kabeln och tryck Enter' | Out-Null }",
      "}",
      "$nr = ($klara[0] -split '\\t')[0]",
      "function T([string]$kommando) { & $adb -s $nr shell $kommando }",
      "function Finns($app) { [bool]((T \"pm list packages --user 0 $app\") -match \"^package:$app\\s*$\") }",
      "function Installera($fil, $app) {",
      "  & $adb -s $nr install -r $fil",
      "  if (-not (Finns $app)) { throw \"$app gick inte att installera\" }",
      "  if (-not ((T \"pm clear $app\") -match 'Success')) { throw \"$app gick inte att tömma. Avinstallera den på telefonen och börja om\" }",
      "}",
      "$modell = \"$(T 'getprop ro.product.manufacturer') $(T 'getprop ro.product.model')\"",
      "if (Finns '" + HJ + "') { throw \"$modell har redan Fjärrhjälp. Det är nog den gamla telefonen. Inget är ändrat\" }",
      "$fanns = Finns '" + GK + "'",
      "if ($fanns) { Write-Host 'GK Launcher finns redan på telefonen och rörs inte.' }",
      "if ((Read-Host \"Hittade $modell. Är det den NYA telefonen? Skriv ja\") -ne 'ja') { throw 'Avbrutet. Inget är ändrat' }",
      "if (-not $fanns) { Installera $launcher '" + GK + "' }",
      "Installera $hjalp '" + HJ + "'",
      "while ($true) {",
      "  T 'pm grant --user 0 " + HJ + " android.permission.WRITE_SECURE_SETTINGS; pm grant --user 0 " + GK + " android.permission.WRITE_SECURE_SETTINGS' | Out-Null",
      "  if ((T 'dumpsys package " + HJ + "') -match 'WRITE_SECURE_SETTINGS: granted=true') { break }",
      "  Read-Host 'Telefonen nekar behörigheten. På OnePlus: slå på Avaktivera behörighetsövervakning sist i Utvecklaralternativ, starta om telefonen och tryck Enter' | Out-Null",
      "  & $adb -s $nr wait-for-device",
      "}",
      "T 'appops set " + HJ + " SYSTEM_ALERT_WINDOW allow; dumpsys deviceidle whitelist +" + HJ + "' | Out-Null",
      "try {",
      "  & $adb -s $nr tcpip 5555; Start-Sleep 4; & $adb -s $nr wait-for-device",
      "  T 'am start -n " + HJ + "/.Skarm --ez godkann true' | Out-Null",
      "  Read-Host 'Kryssa i Tillåt alltid och tryck Tillåt på telefonen, även om den frågar om wifi-nätet. Tryck Enter när det står Godkänd' | Out-Null",
      "} finally { & $adb -s $nr usb; Start-Sleep 4; & $adb -s $nr wait-for-device }",
      "T 'am start -n " + GK + "/.MainActivity' | Out-Null",
      "Write-Host 'Klart. Gå tillbaka till guiden i hubben.'",
      "}"].join('\n');
  }
  function skapaKommando() {
    if (arbetar) return;
    var kod = bygge();
    if (!kod) { sag('Det finns inget bygge av launchern att lägga in.', true); return; }
    arbetar = true; sag('Hämtar länkarna…'); rita();
    Promise.all([C.api('mobil', { gor: 'apk', versionCode: kod }),
      fetch('hjalp/version.json', { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('Fjärrhjälps version gick inte att läsa'); return r.json(); })
    ]).then(function (s) {
      // Båda hamnar i ett kommando som körs på datorn
      if (!/^https:\/\/[^'\s`$]+$/.test(s[0].apk.url) || !/^[0-9a-f]{64}$/.test(s[0].apk.sha256) || !(s[1].kod > 0) || !/^[0-9a-f]{64}$/.test(s[1].sha256)) throw new Error('Länken till launchern ser fel ut');
      kommando = skript(s[0].apk, { url: new URL('hjalp/Fjarrhjalp-' + Number(s[1].kod) + '.apk', location.href.split('#')[0]).href, sha256: s[1].sha256 });
      kommandoTid = Date.now(); sag('');
    }).catch(function (e) { sag(e.message, true); }).then(function () { arbetar = false; rita(); });
  }

  /* ---------- Apparna ---------- */
  function hamtaLista(e) {
    if (!e || e.status !== 'godkand') return;
    var d = String(e.applista || '');
    if (!d || hamtar[e.id] || listor[e.id] && listor[e.id].d === d) return;
    hamtar[e.id] = true;
    C.api('hjalpAgare', { gor: 'appar', id: e.id }).then(function (s) {
      var l = s.applista, eget = l && (l.listor || []).filter(function (x) { return !x.konto; })[0];
      if (eget) listor[e.id] = { d: d, appar: eget.appar };
    }).catch(function (x) { sag(x.message, true); }).then(function () { hamtar[e.id] = false; rita(); });
  }
  function saknas() {
    var g = listor[S.franHj], e = tillHj(), n = e && listor[e.id];
    if (!g || !n) return null;
    var har = {}, ut = { play: [], annat: [] };
    n.appar.forEach(function (a) { har[a.p] = true; });
    g.appar.forEach(function (a) {
      if (har[a.p] || klara[a.p] || a.vara || window.HubHjalp.android(a)) return;
      (a.v === 'com.android.vending' && !/^org\.chromium\.webapk\./.test(a.p) ? ut.play : ut.annat).push(a);
    });
    function ordna(a, b) { return a.n.localeCompare(b.n, 'sv'); }
    ut.play.sort(ordna); ut.annat.sort(ordna);
    return ut;
  }
  /* Körs på den nya telefonen: öppnar Play-sidan, väntar tills nedladdningen börjat eller appen finns och går sedan till nästa. Trycker aldrig själv.
   * Lämnar någon Play Butik stannar det, så att telefonen aldrig går att fastna i. oppen = sidan som redan är framme. */
  function playSkript(paket, oppen) {
    return "O=" + (oppen || '-') + "; T=$(($(date +%s)+100))\n" +
      "finns() { pm path --user 0 $1 >/dev/null 2>&1; }\n" +
      "borjat() { dumpsys package installs 2>/dev/null | sed -nE '/^Active install sessions/,/^(Finalized|Historical)/p' | grep -qE \"(appPackageName|mPackageName)=$1( |\\$)\"; }\n" +
      "play() { dumpsys window displays 2>/dev/null | grep -m1 mFocusedApp= | grep -q ' com.android.vending/'; }\n" +
      "for P in " + paket.join(' ') + "; do\n" +
      "finns $P && { echo klar $P; continue; }\n" +
      "borjat $P && { echo klar $P; continue; }\n" +
      "[ $O = $P ] && play || am start -a android.intent.action.VIEW -d market://details?id=$P -p com.android.vending >/dev/null 2>&1\n" +
      "I=0; B=0; while :; do sleep 1; I=$((I+1))\n" +
      "if finns $P || borjat $P; then echo klar $P; break; fi\n" +
      "if play; then B=0; else B=$((B+1)); fi\n" +
      "[ $I -gt 8 ] && [ $B -ge 3 ] && { echo lamnade $P; exit 0; }\n" +
      "[ $(date +%s) -ge $T ] && { echo vid $P; exit 0; }\n" +
      "done; done; echo slut";
  }
  /* Högst så många som ryms i ett uppdrag. */
  function omgang(alla) { var ut = [], n = 0; alla.some(function (p) { n += p.length + 1; if (n > 900 || ut.length >= 15) return true; ut.push(p); return false; }); return ut; }
  function namnPa(p) { var a = (listor[S.franHj] || { appar: [] }).appar.filter(function (x) { return x.p === p; })[0]; return a ? a.n || p : p; }
  function startaAppar() {
    if (kor) return;
    var denna = kor = { nr: ++korNr, vid: '', varv: 0 };
    appSvar = ''; varv(denna);
  }
  function varv(denna) {
    var e = tillHj(), s = saknas(), kvar = s ? s.play.map(function (a) { return a.p; }).filter(function (p) { return !bort[p]; }) : [];
    if (kor !== denna) return;
    if (!e || !kvar.length) { stanna(denna, 'Alla valda appar är på plats eller laddas ner.'); return; }
    if (denna.vid !== kvar[0]) denna.varv = 0;
    rita();
    window.HubHjalp.utfor(e, 'adb', { cmd: playSkript(omgang(kvar), denna.vid), sek: 118 }).then(function (r) {
      if (kor !== denna) return;
      var sist = '', vid = '', rader = String(r.text || '').split('\n');
      rader.forEach(function (rad) {
        var m = /^(klar|vid|lamnade) ([\w.]+)$/.exec(rad.trim());
        if (rad.trim() === 'slut') sist = 'slut';
        if (!m) return;
        if (m[1] === 'klar') klara[m[2]] = true; else { sist = m[1]; vid = m[2]; }
      });
      if (!r.ok || !sist) throw new Error('Telefonen svarade: ' + (r.text || 'inget'));
      if (sist === 'lamnade') { stanna(denna, 'Stannade vid ' + namnPa(vid) + ', för Play Butik stängdes på telefonen. Fortsätt, eller ta bort krysset för appen om den ska hoppas över.'); return; }
      if (sist === 'vid') {
        denna.varv = denna.vid === vid ? denna.varv + 1 : 1; denna.vid = vid;
        if (denna.varv >= 3) { stanna(denna, 'Väntade länge på ' + namnPa(vid) + '. Tryck Installera på telefonen, eller ta bort krysset för appen, och fortsätt sedan.'); return; }
      } else denna.vid = '';
      varv(denna);
    }).catch(function (x) { if (kor === denna) stanna(denna, x.message, true); });
  }
  function stanna(denna, text, fel) { if (kor !== denna) return; kor = null; appSvar = text || ''; if (fel) olast = window.HubHjalp.olast(); rita(); }

  /* ---------- Rita ---------- */
  function p(text, cls) { return C.el('p', cls || 'small', text); }
  function rad(barn) { return K.nod('div', 'adm-knappar hj-rad', barn); }
  function lista(rader) { return K.nod('ol', 'small mk-lista', rader.map(function (t) { return C.el('li', null, t); })); }

  function ritaStart() {
    var val = K.D().phones.filter(function (x) { return !x.sekundar && !x.franko; }), fran = '';
    var s = K.valj([['', 'Välj telefon…']].concat(val.map(function (x) { return [x.id, x.name]; })), '', function (v) { fran = v; b.disabled = !v; }, 'Telefonen som ska bytas ut');
    var b = K.knapp('Börja', 'prim', function () { if (fran) borja(tel(fran)); }, true);
    return [p('Guiden går från första uppstarten till att apparna och hemskärmarna är på plats. Den gamla telefonen ändras inte, och du kan stänga och fortsätta senare.'),
      p('Vilken telefon ska bytas ut?'), rad([s, b])];
  }

  function steg1() {
    var f = tel(S.fran), e = hj(S.franHj), k = kopior()[0], farsk = k && Date.now() - new Date(k.created) < 86400000;
    var app = e && listor[e.id];
    return { klar: !!(farsk && app), rub: 'Förbered ' + f.name, barn: [
      K.nod('div', 'mk-sida', [C.el('span', farsk ? 'small good' : 'small warn', k ? 'Senaste kopian av hemskärmarna togs ' + K.sedan(k.created) + '.' : 'Det finns ingen kopia av hemskärmarna än.'),
        f.backupRequested ? C.el('span', 'muted small', 'Beställd, tas när telefonen synkar') : K.knapp('Ta kopia nu', null, function () { K.gor({ gor: 'kopia', device: f.id }, 'Beställd. Öppna hemskärmen på ' + f.name + '.'); })]),
      p(app ? 'Applistan är sparad, ' + app.appar.length + ' appar.' : e ? 'Applistan hämtas från Fjärrhjälp.' : 'Fjärrhjälp hittas inte på telefonen, så hubben vet inte vilka appar den har. Resten av guiden fungerar ändå.', app ? 'small good' : 'small warn'),
      p('Appar som WhatsApp, BankID och autentiseringsappar har egna sätt att flytta. Gör det medan den gamla fungerar, och nollställ den inte förrän allt är klart.', 'muted small')] };
  }
  function steg2() {
    return { klar: !!S.till || K.NYA().length > 0, rub: 'Starta den nya telefonen', barn: [
      lista(['Slå på den och anslut till wifi hemma.',
        'Tryck Kopiera när den frågar om appar och data. Använd en kabel mellan telefonerna om det går, det är Googles rekommendation. Annars går det trådlöst eller från Googles säkerhetskopia.',
        'Logga in med samma Google-konto och välj allt som ska med.',
        'Vänta tills apparna har laddats ner.']),
      p('Google säger att kopieringen bara går att göra en gång och helst under uppstarten, så hoppa inte över den. GK Launcher och Fjärrhjälp följer inte med. De kommer i nästa steg.', 'muted small')] };
  }
  function steg3() {
    var gammalt = kommando && Date.now() - kommandoTid > 240000, barn = [
      lista(['På den nya: Inställningar, Om telefonen. Tryck sju gånger på versionsnumret (build-numret).',
        'Öppna Utvecklaralternativ, oftast under System, och slå på USB-felsökning.',
        'Dra ur andra telefoner och sätt i den nya i datorn.',
        'Skapa kommandot här, klistra in det i PowerShell på datorn och följ det som står där.']),
      rad([K.knapp(kommando ? 'Skapa nytt kommando' : 'Skapa kommando', kommando && !gammalt ? null : 'prim', skapaKommando, arbetar),
        kommando && !gammalt ? K.knapp('Kopiera', 'prim', function () {
          var b = this;
          if (navigator.clipboard) navigator.clipboard.writeText(kommando).then(function () { b.textContent = 'Kopierat'; }, function () { sag('Markera texten och kopiera den för hand.', true); }); else sag('Markera texten och kopiera den för hand.', true);
        }) : null])];
    if (kommando) barn.push(gammalt ? p('Länken i kommandot gäller bara i fem minuter. Skapa ett nytt.', 'small warn') : C.el('pre', 'hj-svar mb-kommando', kommando));
    barn.push(p('Kommandot lägger in GK Launcher och Fjärrhjälp och ger dem rättigheterna. Det frågar innan något ändras och stannar om telefonen redan har Fjärrhjälp.', 'muted small'));
    return { klar: !!(S.till || K.NYA().length) && nyHj().length > 0, rub: 'Lägg in GK Launcher och Fjärrhjälp med kabel', barn: barn };
  }
  function koppla(n) {
    var f = tel(S.fran), fore = K.D().phones.map(function (x) { return x.id; });
    K.gor({ gor: 'godkann', ref: n.ref, name: f.name + ' (ny)', delar: K.delarna(f) }, 'Kopplad.').then(function (s) {
      var ny = s && s.mobil && s.mobil.phones.filter(function (x) { return fore.indexOf(x.id) < 0; })[0];
      if (!ny || !S) { rita(); return; }
      S.till = ny.id; spara();
      // Samma kanal och spärr som den gamla, annars får den nya varje beta
      var extra = { gor: 'enhet', device: ny.id, channel: f.channel === 'stabil' ? 'stabil' : 'beta', ownWidgets: f.ownWidgets };
      if (f.update) extra.update = f.update;
      return K.gor(extra, 'Kopplad, med samma val som ' + f.name + '.').then(rita);
    });
  }
  function steg4() {
    var f = tel(S.fran), t = tel(S.till), e = tillHj(), barn = [];
    if (t) barn.push(K.nod('div', 'mk-sida', [C.el('span', 'small good', 'GK Launcher är kopplad: ' + t.name + ', ' + K.modell(t) + '.'), K.knapp('Fel telefon', null, function () { S.till = ''; delete S.bestalld; spara(); rita(); })]));
    else {
      K.NYA().filter(function (n) { return n.status !== 'godkand'; }).forEach(function (n) {
        barn.push(K.nod('div', 'mk-ny', [K.nod('div', null, [C.el('div', 'mk-kod', n.kod), C.el('div', 'muted small', 'GK Launcher på ' + K.modell({ model: n.modell }) + '. Samma kod ska stå på telefonen under Inställningar, System, Synk.')]),
          K.nod('div', 'adm-knappar', K.knapp('Koden stämmer', 'prim', function () { K.bekrafta(this, 'Ja, koppla som ' + f.name + ' (ny)', 'Får samma val som ' + f.name + '.', function () { koppla(n); }); }))]));
      });
      var finns = nyaTel();
      if (finns.length) barn.push(rad([C.el('span', 'small', 'Redan kopplad?'), K.valj([['', 'Välj den nya telefonen…']].concat(finns.map(function (x) { return [x.id, x.name + ', ' + K.modell(x)]; })), '', function (v) { if (v) { S.till = v; spara(); rita(); } }, 'Den nya telefonen')]));
      if (!barn.length) barn.push(p('Väntar på att GK Launcher på den nya telefonen ska höra av sig. Öppna den, så syns koden här inom en minut.', 'muted small'));
    }
    if (e) {
      var brist = e.lage ? window.HubHjalp.brist(e) : '';
      barn.push(p('Fjärrhjälp är kopplad.', 'small good'));
      if (brist) barn.push(p(brist, 'small warn'));
    } else {
      nyHj().filter(function (x) { return x.status === 'vantar'; }).forEach(function (x) {
        barn.push(K.nod('div', 'mk-ny', [K.nod('div', null, [C.el('div', 'mk-kod', x.kod), C.el('div', 'muted small', 'Fjärrhjälp på ' + K.modell({ model: x.modell }) + '. Samma kod ska stå i appen Fjärrhjälp.')]),
          K.nod('div', 'adm-knappar', K.knapp('Koden stämmer', 'prim', function () {
            K.bekrafta(this, 'Ja, koppla Fjärrhjälp', 'Som ' + f.name + ' (ny).', function () {
              arbetar = true; sag('Sparar…');
              C.api('hjalpAgare', { gor: 'godkann', id: x.id, namn: (f.name + ' (ny)').slice(0, 40), grupp: 'vara' }).then(function (s) { K.taHjalp(s.enheter); sag(''); }).catch(function (y) { sag(y.message, true); }).then(function () { arbetar = false; rita(); });
            });
          }))]));
      });
      if (nyHj().length > 1 && !nyHj().some(function (x) { return x.status === 'vantar'; })) barn.push(p('Flera nya enheter av samma modell har Fjärrhjälp. Ta bort den som är fel i fliken Fjärrhjälp.', 'small warn'));
      else if (!nyHj().length) barn.push(p('Fjärrhjälp på den nya telefonen har inte hört av sig än.', 'muted small'));
    }
    return { klar: !!t && !!e, rub: 'Koppla den nya till hubben', barn: barn };
  }
  function steg5() {
    var s = saknas(), e = tillHj(), barn = [];
    if (!S.franHj) barn.push(p('Applistan saknas för den gamla telefonen, så det här steget går inte att göra. Jämför apparna för hand.', 'muted small'));
    else if (!e) barn.push(p('Koppla Fjärrhjälp på den nya telefonen först.', 'muted small'));
    else if (!s) barn.push(p('Väntar på applistorna. De kommer när telefonerna hör av sig, inom några minuter.', 'muted small'));
    else {
      var valda = s.play.filter(function (a) { return !bort[a.p]; });
      barn.push(p(s.play.length ? s.play.length + (s.play.length === 1 ? ' app' : ' appar') + ' från Play Butik saknas på den nya. Sidorna öppnas en i taget. Du trycker Installera, och nästa kommer av sig själv.' : 'Alla appar från Play Butik finns på den nya eller laddas ner.', s.play.length ? 'small' : 'small good'));
      if (s.play.length) {
        barn.push(K.nod('div', 'mk-delar', s.play.map(function (a) {
          var c = C.el('input'); c.type = 'checkbox'; c.checked = !bort[a.p]; c.disabled = !!kor;
          c.addEventListener('change', function () { bort[a.p] = !c.checked; rita(); });
          return K.nod('label', null, [c, C.el('span', null, a.n || a.p)]);
        })));
        if (kor) barn.push(K.nod('div', 'mk-sida', [C.el('span', 'small', (kor.vid ? 'Väntar på ' + namnPa(kor.vid) + '. ' : 'Öppnar Play Butik på den nya telefonen. ') + 'Håll den olåst. Kostar en app pengar eller inte finns kvar, gå till hemskärmen på telefonen, så stannar det här.'),
          K.knapp('Stanna', null, function () { var d = kor; window.HubHjalp.slappUtfor(); stanna(d, 'Stannat. Telefonen kan öppna någon sida till innan den slutar.'); })]));
        else if (olast) barn.push(rad([K.knapp(valda.length ? 'Öppna ' + valda.length + ' i tur och ordning' : 'Inga valda', 'prim', startaAppar, !valda.length)]));
        else barn.push(ritaLas());
      }
      if (appSvar) barn.push(p(appSvar, 'small warn'));
      if (s.annat.length) barn.push(p('Kommer inte från Play Butik och får läggas in för hand: ' + s.annat.map(function (a) { return a.n || a.p; }).join(', ') + '.', 'muted small'));
    }
    barn.push(p('Lägg in apparna före hemskärmarna, så får även deras widgetar plats.', 'muted small'));
    if (!S.apparKlara && !(s && !s.play.length)) barn.push(rad([K.knapp('Gå vidare ändå', null, function () { S.apparKlara = true; spara(); rita(); }, !!kor)]));
    return { klar: !!S.till && (!!S.apparKlara || !!(s && !s.play.length)), rub: 'Hämta apparna som saknas', barn: barn };
  }
  function ritaLas() {
    var f = C.el('input'); f.type = 'password'; f.placeholder = 'Lösenfras'; f.autocomplete = 'current-password'; f.setAttribute('aria-label', 'Lösenfras för Fjärrhjälp');
    function upp() { sag('Öppnar…'); window.HubHjalp.lasUpp(f.value).then(function () { olast = true; sag(''); }).catch(function (x) { sag(x.message, true); }).then(function () { f.value = ''; rita(); }); }
    f.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') upp(); });
    return K.nod('div', null, [p('Lås upp med lösenfrasen för Fjärrhjälp.', 'muted small'), rad([f, K.knapp('Lås upp', 'prim', upp)])]);
  }
  function steg6() {
    var f = tel(S.fran), t = tel(S.till), alla = kopior(), barn = [], vantar = t && t.restoring, gjord = !!(t && S.bestalld && !vantar);
    if (!t) barn.push(p('Koppla den nya telefonen först.', 'muted small'));
    else if (!alla.length) barn.push(p('Det finns ingen kopia från ' + f.name + '. Ta en i steg 1.', 'small warn'));
    else {
      if (vantar) barn.push(K.nod('div', 'mk-sida', [C.el('span', 'small', 'Läggs in när ' + t.name + ' synkar. Öppna hemskärmen på den.'), K.knapp('Avbryt', null, function () { K.gor({ gor: 'avbryt', device: t.id }, 'Avbrutet.').then(function () { delete S.bestalld; spara(); rita(); }); })]));
      else if (gjord) barn.push(p('Hemskärmarna från ' + f.name + ' ligger på ' + t.name + '.', 'small good'));
      var vald = alla.some(function (b) { return b.id === S.kopia; }) ? S.kopia : alla[0].id, b = alla.filter(function (x) { return x.id === vald; })[0];
      if (!vantar) barn.push(rad([K.valj(alla.slice(0, 30).map(function (x) { return [x.id, K.tid(x.created) + (x.name ? ', ' + x.name : '')]; }), vald, function (v) { S.kopia = v; spara(); rita(); }, 'Kopia från ' + f.name),
        K.knapp('Visa', null, function () { K.visaKopia(b, true); }),
        K.knapp(gjord ? 'Lägg in igen' : 'Lägg in på ' + t.name, gjord ? null : 'prim', function () {
          K.bekrafta(this, 'Ja, ersätt allt på ' + t.name, 'Med ' + f.name + ', kopian från ' + K.tid(b.created) + '.', function () {
            K.gor({ gor: 'aterstall', id: b.id, device: t.id }, 'Beställd.').then(function (s) { if (s && S) { S.bestalld = b.id; spara(); } rita(); });
          });
        })]));
      barn.push(p('Bara kopior från ' + f.name + ' visas här. Den nya telefonens egna hemskärmar sparas som en kopia först.', 'muted small'));
    }
    return { klar: gjord, rub: 'Lägg in hemskärmarna', barn: barn };
  }
  function steg7() {
    var f = tel(S.fran);
    return { klar: false, rub: 'Sista kollen', barn: [
      lista(['Välj GK Launcher som hemskärm på den nya telefonen, om den inte redan är det.',
        'Säg ja när launchern frågar om kalender, kontakter och notiser. Behörigheter följer inte med i kopian.',
        'Widgetar från andra appar som Android inte släppte igenom får läggas till för hand.',
        'Prova att ringa, skicka sms och logga in i banken på den nya.',
        'Stäng av USB-felsökning på den nya.',
        'Behåll den gamla en tid. Nollställ den själv när inget saknas, och ta sedan bort den under Enheter.']),
      rad([K.knapp('Avsluta guiden', 'prim', function () { S = null; spara(); dlg.close(); }, !!kor)])] };
  }

  function rita() {
    if (!dlg || !dlg.open || !K.D()) return;
    var a = document.activeElement;
    if (kropp.contains(a) && /^(INPUT|SELECT)$/.test(a.tagName) && a.type !== 'checkbox' && (a.tagName === 'SELECT' || a.value) || kropp.querySelector('.mk-ja')) return;   // någon skriver, väljer eller ska svara
    if (S && !tel(S.fran)) { S = null; spara(); }
    if (S && S.till && !tel(S.till)) { S.till = ''; delete S.bestalld; spara(); }
    var y = kropp.scrollTop, f = S && tel(S.fran), t = S && tel(S.till);
    dlg.querySelector('.mk-vem').replaceChildren(C.el('strong', null, 'Byt till ny telefon'), C.el('span', 'muted small', !S ? '' : 'Från ' + f.name + (t ? ' till ' + t.name : '')));
    if (!S) { kropp.replaceChildren.apply(kropp, ritaStart()); return; }
    hamtaLista(hj(S.franHj)); hamtaLista(tillHj());
    var alla = [steg1(), steg2(), steg3(), steg4(), steg5(), steg6(), steg7()], nu = alla.findIndex(function (s) { return !s.klar; });
    alla.forEach(function (s, i) { if (s.klar && !varKlar[i]) delete oppna[i]; varKlar[i] = s.klar; });   // ett steg som just blev klart fälls ihop
    kropp.replaceChildren.apply(kropp, alla.map(function (s, i) {
      var d = K.nod('details', 'mb-steg' + (s.klar ? ' klar' : i === nu ? ' nu' : ''), [K.nod('summary', null, [s.klar ? K.nod('span', 'mb-nr', K.bock()) : C.el('span', 'mb-nr', String(i + 1)), C.el('strong', null, s.rub)]), K.nod('div', 'mb-inne', s.barn)]);
      d.open = oppna[i] === undefined ? i === nu : oppna[i];
      d.querySelector('summary').addEventListener('click', function () { oppna[i] = !d.open; });
      return d;
    }).concat(rad([K.knapp('Börja om med en annan telefon', null, function () { K.bekrafta(this, 'Ja, börja om', 'Inget ändras på telefonerna.', function () { S = null; spara(); sag(''); rita(); }); }, !!kor)])));
    kropp.scrollTop = y;
  }
  function puls() {
    clearTimeout(timer);
    if (!dlg || !dlg.open) return;
    timer = setTimeout(function () {
      if (!document.hidden) { K.hamtaHjalp().then(rita); if (S && (S.till && tel(S.till) && tel(S.till).restoring || S.fran && tel(S.fran) && tel(S.fran).backupRequested)) K.lasOm(); }
      puls();
    }, 15000);
  }

  window.HubByt = {
    /* kit: Mobilkontrolls egna delar (mobil.js), så att knappar, frågor och listor är desamma. */
    oppna: function (kit) {
      K = kit; C = kit.C;
      if (!dlg) {
        dlg = C.el('dialog', 'rc-dlg mk-dlg mk-byt'); kropp = C.el('div', 'mk-dlg-kropp'); not = C.el('p', 'muted small'); not.setAttribute('role', 'status');
        var x = C.el('button', 'kp-stang', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Stäng'); x.addEventListener('click', function () { dlg.close(); });
        dlg.setAttribute('aria-label', 'Byt till ny telefon');
        dlg.append(K.nod('div', 'mk-dlg-topp', [C.el('div', 'mk-vem'), x, not]), kropp);
        dlg.addEventListener('close', function () { clearTimeout(timer); if (kor) { window.HubHjalp.slappUtfor(); kor = null; } kommando = ''; });
        document.body.appendChild(dlg);
      }
      las(); oppna = {}; appSvar = ''; klara = {}; sag('');
      dlg.showModal(); rita(); puls();
      window.HubHjalp.oppen(C).then(function (o) { olast = o; rita(); }).catch(function (e) { sag(e.message, true); });
    },
    rita: rita,
    sag: function (t, fel) { if (dlg && dlg.open) sag(t, fel); },
    stang: function () { if (dlg && dlg.open) dlg.close(); },
    glom: function () { S = null; spara(); listor = {}; bort = {}; klara = {}; olast = false; }
  };
})();
