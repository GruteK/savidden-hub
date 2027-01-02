# Säkerhet

**Hubben kan inte styra växelriktare, batteri eller något annat hos Victron eller Tibber. Det enda som går att styra
är Nedis/Smart Life-enheter som ägaren själv har kryssat i (se 8).**

1. **Inloggning.** Användarnamn och lösenord (minst 10 tecken, en Script Property per användare) ger en slumpad
   enhetsnyckel som gäller i 90 dagar.
   Servern sparar bara saltade hashar av lösenord och nycklar. 5 fel på 15 minuter för ett användarnamn stänger det namnet
   i 15 minuter, och 20 fel totalt stänger all inloggning i 15 minuter. Okänt namn och fel lösenord ger samma svar.
   Varje försök räknas under lås innan lösenordet kontrolleras, så parallella anrop ger inte fler gissningar.
   En spärr skrivs i fliken `logg` i Import-bladet.
   Varje anrop utom inloggningen kräver en giltig nyckel. Nytt lösenord loggar ut den användarens enheter.
1b. **Inställningar på webbsidan** (`Admin.js`). Bara ägaren (`HUB_AGARE`, kan inte ändras från webben) kommer åt dem,
   och servern kontrollerar det. Inloggad som ägare räcker (inget extra lösenord). Bara nycklarna i en fast lista kan ändras, värden skickas aldrig tillbaka (bara sista
   4 tecknen) och varje ändring loggas i fliken `logg`.
2. **Inga hemligheter i repot.** Tibber- och VRM-token, lösenordshashen och fil-id:n ligger i Script Properties.
   `web/config.js` innehåller bara backend-adressen.
3. **Endast läsning i koden.**
   - API:t har en fast lista med åtgärder (`Main.js`, `OWNER_ACTIONS_`). Styråtgärderna är `nedisSet` och launcherns `styr` (se 8).
   - Tibber-klienten avvisar `mutation` och `subscription` innan något skickas.
   - VRM-klienten gör bara GET, och bara mot sökvägar i `VRM_ALLOWED_PATHS_`.
   - Interna funktioner slutar på `_`.
4. **VRM-token utan skrivrätt.** Rekommendation: skapa en separat VRM-användare med lägsta (läsande) behörighet
   och ta token därifrån. Då kan inte ens en läckt token styra anläggningen.
5. **Launcher-feeden** (`summary`) kräver `FEED_KEY` (minst 32 tecken) och ger bara en liten sammanfattning.
   Den är avstängd tills nyckeln sätts.
   Med `KALENDER_ICS` satt ingår även den kalenderns händelser (titel, tid, plats) för alla telefoner med `FEED_KEY`.
   Den hemliga iCal-adressen lämnar aldrig servern och loggas inte. Töm nyckeln för att stänga av.
6. **Webbsidan** har en strikt Content-Security-Policy och sparar data lokalt bara efter inloggning.
   "Logga ut" rensar den lokala cachen och nyckeln.
7. **Kodvägen.** Apps Script hämtar ny kod bara från `backend/` på `main` i GruteK/savidden-hub, kontrollerar
   syntaxen och publicerar den som en ny version (`Uppdatera.js`). Koden installeras bara om varje commit sedan
   förra installationen är signerad och verifierad av GitHub ("Verified"). Commits från Claude och
   sammanslagningar i GitHubs webbgränssnitt är det; en vanlig `git push` från en dator utan signering är det inte.
   Den som kan pusha signerade commits till `main` styr ändå koden, så skrivrätten till repot ska bara ha ägaren
   och GitHub-kontot ska ha tvåstegsverifiering.

8. **Styrning av Nedis/Smart Life** (`Nedis.js`, fliken Smarta hem).
   - Bara ägaren kan styra, och servern kontrollerar det.
   - Inget kan styras förrän ägaren kryssat i enheten (`NEDIS_TILLATNA`, tom från början). Varje ändring av
     listan loggas.
   - Bara kommandona i `NEDIS_KODER_`: av/på, ljusstyrka och färgtemperatur, med typkontroll och högst 4 per anrop.
     Stickproppar och brytare får bara slås av och på.
   - Att slå AV kräver `confirm: true` (två klick på sidan), annars svarar servern 409. Det skyddar mot att en
     stickpropp till t.ex. frysarna stängs av av misstag.
   - Varje kommando loggas i fliken `logg`. Token finns bara i `NEDIS_AUTH`, och den skickas bara till Tuyas egna
     https-adresser.
   - Launcherns widget Styrning (action `styr`, FEED_KEY) går genom samma kontroller: bara ikryssade enheter, bara av/på och ljusstyrka, stickpropp av bara med bekräftelse, högst 60 kommandon per 10 min. `FEED_STYR=0` stänger av den vägen.
   - Launcherns kamerawidget (action `kamera`, FEED_KEY) får bara en tillfällig videoadress för kameror som ägaren kryssat i (`NEDIS_KAMEROR`), högst 40 per 10 min. `FEED_KAMERA=0` stänger av.
   - Kamerorna hemma på hubbens sida (`nedisKameraStream`, `kameraBild`): bara ägaren och Jessi (`farSeKameror_`). Vilka kameror som får visas väljer bara ägaren.
   - Kortet Andra kameror: bara ägaren kan ändra listan (`sattWebbkameror`), bara https-adresser. Webbläsaren hämtar bilderna direkt från källan utan referrer; inget går via backend.
   - Victron och Tibber nås aldrig härifrån.
9. **Automationsregler** (`Regler.js`, fliken Automation, bara ägaren).
   - Reglerna (`REGLER`) skapas och ändras bara av ägaren. De styr bara genom `nedisSet_`, alltså bara ikryssade
     enheter och samma kommandovitlista som ovan.
   - En regel får stänga AV en stickpropp eller brytare (direkt eller med "gör tvärtom") bara om ägaren kryssat i
     "får stänga av" för just den enheten i just den regeln. Servern vägrar annars spara regeln och hoppar över
     kommandot vid körning.
   - Högst 40 kommandon per rullande timme och en körning per regel och minut, så två regler inte kan slå av och
     på i en loop. Allt loggas (`REGLER_LOGG` och fliken `logg`).
   - Brandlarm (2026-12-19): en regel kan BLINKA lampor medan en brandvarnare larmar. Bara ikryssade lampor
     (lampkategori, aldrig stickproppar), högst 30 min per larm, sedan lämnas de tända.
   - Egna grupper (`REGLER_GRUPPER`, 2026-12-20): GÖR på en grupp styr bara gruppens ikryssade enheter, med samma
     kontroller som en enskild enhet. Stickproppar i en grupp stängs bara av med ägarens kryss för just den regeln.
   - Triggern `jobRegler` finns bara när någon regel är aktiv, och anropar Tuya bara när en regel kan utlösas.

Styrning av växelriktaren (MQTT) följer [docs/STYRNING-SAKERHET.md](docs/STYRNING-SAKERHET.md) och är inte byggd än.

## Mobilkontroll och nya telefoner (2026-12-25)

- `parkoppla` är öppen utan nyckel men lämnar inget ut förrän ägaren godkänt anmälan. Bara hemlighetens SHA-256 sparas,
  högst 12 anmälningar, de glöms efter 24 timmar och anropen har ett tak per timme. Godkänn bara när koden stämmer med
  den på telefonen: `modell` är telefonens egen uppgift och bevisar inget.
- Ronnys platta (2026-12-27, `typ: "ronny"`) godkänns i samma lista men får inga nycklar av hubben. Ronnys backend skickar
  plattans hemlighet till `ronnykoppling`, som bara svarar ja eller nej, i högst en timme efter godkännandet. Sorten sätts när
  raden skapas och kan inte bytas, så en godkänd platta kan aldrig få en telefons nycklar eller tvärtom.
- PIN-koden till inställningarna i Ronnys Hub visas i Fjärrhjälp, bara för ägaren och bara för godkända enheter som har appen. Hubben
  läser den från Ronnys backend varje gång och sparar eller loggar den aldrig, varken i skriptet eller i webbläsaren. Frågan bär ett
  engångsvärde som gäller i högst en minut, och Ronnys backend svarar först när hubben bekräftat det (`ronnypin`).
- En ny enhet får en egen app-nyckel och en egen läsnyckel till hubben, inte de gemensamma. App-nyckeln hämtas från
  launcherns backend när den godkända telefonen frågar och sparas aldrig i hubben. Av läsnyckeln sparas bara SHA-256, i
  Script Property `FEED_ENHETER` ihop med delarna ägaren valt.
- Valet spärras i hubben, inte bara i appen: bortvalda block hämtas inte och skickas inte, och deras actions ger 403.
  Block utan del i `FEED_DEL_` (Feed.js) skickas aldrig till en enhet med urval. Koppla från drar in båda nycklarna.
- Enheternas status (2026-12-27, action `enheter`) ingår aldrig i "allt". Den måste kryssas i för just den enheten och kräver
  enhetens egen nyckel, så `FEED_KEY` räcker inte. Svaret har inga platser, nycklar eller id:n.
- Lapparna mellan Niklas och Jessi (2026-12-29, action `lappar`) ligger bara i `data/delat/lappar.json` i Drive. Texterna loggas aldrig
  och går aldrig med i en push, som bara säger att något ändrats. Enheten uppger själv vem som skrev, så det är ingen inloggning.
- Musikstyrningen mellan telefon och platta (2026-12-31, action `musik`) går direkt över wifi, aldrig genom hubben. `data/delat/musik.json` har plattans
  adress på hemmets nät och en slumpad nyckel. Med den går det bara att styra musiken, och bara från samma nät. Allt mellan enheterna krypteras med AES-GCM.
- Den interaktiva bujon (2026-12-29, action `hubbBujo`, backend/Bujon.js) kräver inloggning. Varje inloggning har sin egen bok, och
  hubbens ägare kan inte läsa någon annans genom hubben. Filerna ligger i ägarens Drive. Bara det som uttryckligen delas syns för den
  andra av Niklas och Jessi. Widgeten Bujjo i launchern kopplas med en kod (gäller i tio minuter, även för flera enheter) från sidan Bujjo och får en egen nyckel till
  en enda bok, där bara nyckelns SHA-256 sparas. Den kopplas från på samma sida. Texterna loggas aldrig, går aldrig i en push och sparas aldrig i webbläsarens lager.
- Den gemensamma inköpslistan (2026-12-29, action `inkop`) ligger bara i `data/delat/inkop.json` i Drive och kräver att delen är vald för
  enheten. Pushen bär inget av innehållet.
- Enheter från före valet delar `FEED_KEY` och app-nyckeln. Ett urval byter deras läsnyckel på enheten, men den som redan
  känner till `FEED_KEY` kan använda den tills den byts. App-nyckeln byts inte.
- `mobil` kräver ägaren. `LAUNCHER_BUILD_KEY` kan sedan Mobilkontroll även styra uppdateringar, kopior och hämta app-nyckeln.
- Senaste position (2026-12-26): slås bara på av den som har enheten, i launcherns inställningar, aldrig från hubben. Launcherns
  backend sparar bara den senaste i Script Property `PLATSER`, ingen historik, och lämnar den bara via `mobil` (ägaren).
  Avstängning, frånkoppling och borttagning raderar den. Den som har `LAUNCHER_BUILD_KEY` kan läsa den.
- Trådlös felsökning (2026-12-26): ägaren kan be en enhet slå på Androids trådlösa felsökning i 30 minuter (`mobil`, åtgärden `felsok`).
  Det fungerar bara på en enhet som fått `WRITE_SECURE_SETTINGS` med kabel från en dator, och kan stängas av i launcherns
  inställningar. Enheten hämtar begäran själv, den gäller en gång och högst en timme, och bara datorer som är godkända på
  enheten kan ansluta. Den som har `LAUNCHER_BUILD_KEY` kan också begära den. Ta tillbaka: `adb shell pm revoke`.
- Byt till ny telefon (2026-12-27, `web/bytmobil.js`): använder bara de åtgärder som redan finns. Guiden visar bara kopior från den telefon
  som byts ut och lägger bara in dem på en telefon som kommit till sedan bytet började. Kommandot till datorn kontrollerar filernas SHA-256,
  stannar om telefonen redan har Fjärrhjälp och tömmer en app som just installerats: Android kan annars lägga in den gamla telefonens
  data ur Googles säkerhetskopia, även dess enhets-id och nycklar. En app som redan fanns töms aldrig.
- Förhandsvisningen körs i en ram med `sandbox="allow-scripts"` utan egen adress, så den når inte inloggningen.

## Fjärrhjälp (2026-12-26)

- Firebases databas (`backend/Firebase.js`, 2026-12-27) är låst för utomstående. Hubben sätter reglerna: ägaren skriver uppdrag, bara den enheten
  läser dem och svarar. Inloggningarna gör hubben med tjänstkontots nyckel, och rätten går ut efter några timmar (`till`) även om Firebase
  förnyar inloggningen. Databasen är som hubben bara en brevlåda: uppdragen är signerade och kontrolleras av appen.
  Efter varje byte av Firebase-nyckel provas reglerna på riktigt, och resultatet står i loggen (`firebase`).
  Webbens säkerhetsregel (CSP i `web/index.html`) släpper bara fram till Googles inloggning och `*.firebasedatabase.app`. Stjärnan behövs: databasen skickar vidare till egna servernamn.
- Appen `hjalpapp/` har full ADB-rätt på enheten den ligger på. Därför är hubben bara en brevlåda: varje uppdrag signeras i ägarens
  webbläsare (ECDSA P-256) och kontrolleras av appen. Signeringsnyckeln ligger i `HJALP_NYCKEL`, krypterad med ägarens lösenfras
  (PBKDF2 600 000 varv, AES-GCM). Den som kommer åt hubben eller Google-kontot kan alltså inte styra en enhet utan lösenfrasen.
- Undantaget är webbkoden: den som kan ändra `web/` kan fånga lösenfrasen när den skrivs in. Skrivrätten till repot ska bara ha ägaren.
- Den öppnade nyckeln ligger kvar i tolv timmar i webbläsaren den öppnades i (Niklas 2026-12-26), i IndexedDB som en CryptoKey som inte
  går att läsa ut. Lösenfrasen sparas inte. Knappen Lås och utloggning tar bort den i alla flikar. Under tiden kan den som använder
  webbläsaren, eller annan kod på samma adress (`grutek.github.io`), signera uppdrag. Lås därför på en dator som andra använder.
- Ett uppdrag gäller en enhet, har ett löpnummer som måste öka och en sluttid. Appen tar emot hubbens publika nyckel en enda gång,
  och samma avtryck ska synas i hubben och på enheten.
- Text till enheten, till exempel ett lösenord, krypteras i webbläsaren med enhetens egen nyckel (RSA-OAEP). Skärmbilder ligger i
  cachen i 15 minuter och text i en timme. Loggen får bara uppdragets sort.
- Av/på per enhet (`hjalpAgare` gor=av) sitter i hubben, inte på enheten: avstängd töms kön, nya uppdrag nekas och enheten frågar var 15:e minut. Att slå på kräver bara ägarens inloggning, men uppdragen kräver fortfarande lösenfrasen.
- Ingen skärmbild utan att det syns på enheten: remsan och en röd ring visas i kontot som används. Är det ett annat konto än ägarens (Jessis på plattan) läggs appen till där via ADB och visar bara remsan. Går det inte avbryts uppdraget. Mottagaren kräver behörigheten DUMP, som vanliga appar inte kan få.
- Undantaget från signeringen är felloggen när Ronny tryckt på Rapportera fel (`backend/Felrapport.js`). Hubben skickar då bara rapportens id,
  och appen kör en samling som är inbyggd i den (`Rapport.java`): enhetens läge, våra tre appars varningar och krascher och namnen på appar som
  lagts till den senaste månaden. Andra appars loggar läses inte. Adressernas frågedel, e-post och långa koder tas bort innan loggen skickas.
  Den som kommer åt hubben kan alltså be om den loggen, men inte om något annat. Högst var tredje minut, och inte alls när enheten är avstängd i hubben.
- Rapporterna (vad Ronny skrev, felkoder och logg) ligger i `data/ronny-rapporter.json` i Drive, högst 30 stycken, tills ägaren tar bort dem.
- Fjärrhjälp 1.8 skickar listan över tillagda appar när hubben frågar, och hubben frågar bara enheter under Ronny (`backend/Ronnyappar.js`): namn,
  datum, varifrån appen kom och känsliga rätter. Aldrig vad som görs i dem. Listan ligger i `data/ronny-appar.json` i Drive. Appar som tas bort via Fjärrhjälp loggas i
  `data/borttagna-appar.json` (enhet, app, tid och resultat, de 500 senaste). Att ta bort appar är ett
  signerat uppdrag. Appen nekar systemappar och våra egna tre.
- `ronnyInnehall` läser ett inlägg (quiz, bildspel, minne eller veckans fråga) ur Ronnyhubs ark. Bara ägaren, bara läsning, sparas inte i webbläsaren.
  Bilderna hämtas direkt från Drive utan referrer. De är sedan tidigare delade med länk av Ronnyhub, och inget fil-id finns i repot.
- `ronnyrapport` är öppen utan nyckel: den får bara hubben att läsa fliken Felrapporter i Ronnyhubs ark. Högst 30 gånger i timmen.
- `fjarrhjalp` är öppen utan nyckel men lämnar inget ut förrän ägaren godkänt koden. Bara hemlighetens SHA-256 sparas.
- Appar uppdateras bara om paketet finns i en fast lista, kontrollsumman i det signerade uppdraget stämmer och signaturen är
  samma som på den installerade appen.
- Återställning av Ronnys data skriver i Ronnyhubs kalkylark. Bara ägaren, med bekräftelse, och nuläget kopieras först.

10. **Kontoutdrag från mejlen** (`EkoMejl.js`, Ekonomi > Import).
    - Bara läsning i Gmail. Mejl ändras eller raderas aldrig, och deras text sparas inte.
    - Avsändare, etikett och person ligger i `data/eko/mejlkonfig.json` i ägarens Drive, inte i repot. Utan filen är importen av.
    - Importloggen (`data/eko/importlogg.json`) har bara filnamn, konto, antal rader och period, inga transaktioner.
    - Avsändaren måste stämma exakt och Gmail ha godkänt den (`dmarc=pass`). Rader hamnar bara på den personens konton.

11. **Layouten** (`backend/Layout.js`, knappen Layout).
    - Alla inloggade kan spara sin egen (`data/layout/min-<användare>.json`). Bara ägaren kan skicka ut en till alla eller ångra utskicket.
    - Filerna har bara kortens plats, storlek, visning och egna rubriker. Formen kontrolleras på servern och storleken är begränsad.
12. **Brandlarmet i appen** (`Brand.js`, `Savidden`-appen).
   - Åtgärden `brand` kräver inloggning. En telefon kan bara anmäla sig själv, ta bort sig själv och beställa ett prov till sig själv. Högst åtta telefoner.
   - Hubben skickar push via Firebase. Google ser varnarens namn och tiden, inget annat. Nyckelfilen (`FIREBASE_NYCKEL`) ligger i Script Properties och gäller ett eget
     Firebase-projekt som inte innehåller något annat. `FIREBASE_APP` är ingen hemlighet: telefonen behöver värdena.
   - Telefonen tas bort vid utloggning, byte av lösenord, när användaren tas bort och när Google säger att adressen inte finns. En inloggning som bara gått ut stoppar
     inte larmen, och appen säger då till om att logga in igen.
   - Notisen om elen till kaninerna och frysarna (`Elvakt.js`) går samma väg, bara till ägarens telefoner. Google ser varningens text och tid. Vakten läser bara:
     kamerornas status i Smart Life och växelriktarens effekt ut. Den styr inget.

13. **Stäng av byggdatorn** (`backend/Dator.js`, datorkortet i Mobilkontroll).
    - Åtgärden `datorAv` är bara för ägaren. Hubben når inte datorn: en vakt på datorn frågar hubben (`datorvakt`) och kan bara stänga av datorn. Inget ur svaret körs.
    - Vakten skapar sin egen hemlighet (32 slumpade byte, kvar på datorn). Hubben godtar den bara om dess SHA-256 ligger i `data/dator/nyckel.json` i ägarens Drive.
      Med den går det att läsa beställningen och berätta läget, inte att beställa. Högst 500 frågor i timmen.
    - En beställning gäller en gång och högst ett dygn framåt. Nedräkningen på tio minuter går att ångra på datorn och i hubben.
    - Klartecknet från Claude (`klart-<id>.json` i samma mapp) gör ingenting utan en beställning från ägaren.
14. **Strömsparläge och väckning av byggdatorn** (samma fil). Bara ägaren. Den väcks bara ur ett strömsparläge som är beställt i hubben, aldrig när den är
   avstängd. Claude får väcka den när ägaren ber om det, med en fil i `data/dator` i ägarens Drive. Väckningssignalen skickas av Fjärrhjälp (från 1.25) på våra egna enheter över
   wifi, aldrig av Ronnys platta. Den kräver inget signerat uppdrag, eftersom den bara kan väcka datorn, inte logga in eller köra något. Hubben sparar datorns
   nätverksadress (MAC), som bara vakten kan lämna. Datorns pinkod finns ingenstans.
15. **Installera nu i kortet Enheter** (`backend/Fjarrhjalp.js`, hjalpTvinga_). Bara ägaren. Enheten får sitt nästa bygge av GK Launcher även med skärmen tänd. Inget signerat uppdrag
   krävs, som för de automatiska uppdateringarna: Fjärrhjälp godtar bara ett nyare bygge med vår signatur. Kanal och spärr gäller, trycket gäller i en kvart, och Ronnys platta ingår inte.
   - Prioriterad Beta (`backend/Savidden.js`, prioDirekt_) gör samma sak utan tryck, för launchern, Savidden och Samtal. Bara ägaren kryssar i den, och den verkar bara på våra enheter som står på Beta medan ADB är på.
   - Avinstallera, installera om och återställ (`appomBe_` i `backend/Savidden.js`, `Om.java` i Fjärrhjälp från 1.28): bara ägaren, bara Savidden och Samtal, aldrig på Ronnys enheter. Hubben minns vad som hände. Kopian av Samtals inställningar lämnar aldrig telefonen, och numren är inte med.
16. **Kontakter** (`backend/Kontakter.js`, `web/kontakter.js`, Mobilkontroll > Kontakter). Bara ägaren, och servern kontrollerar varje anrop. Ingen feednyckel når kontakterna.
   - Behörigheten är en egen OAuth-koppling med bara rätten till kontakter, skild från skriptets egna rättigheter. Förnyelsenyckeln och klienthemligheten ligger i Script Properties och
     lämnar aldrig servern. Godkännandet är bundet till inloggningen som startade det, gäller i tio minuter och en gång. Koppla från på sidan drar in nyckeln hos Google.
   - Det som visas hämtas från Google varje gång. Kontakterna sparas inte i webbläsaren, loggas aldrig och går aldrig i en push.
   - Inget skrivs över: har kontakten ändrats på annat håll sedan den lästes nekas sparningen. Bara de delar som ändrats skickas.
   - För att kunna ångra ligger det som fanns före en ändring i `data/kontakter/` i ägarens Drive i 30 dagar, eller längre om inget nytt ändras.
   - Där ligger också papperskorgen och en kopia av alla kontakter, som tas en gång per dygn (Niklas 2027-01-01). Filerna delas inte. Borttagna ligger kvar tills ägaren rensar dem på sidan.
     Då försvinner de ur filerna direkt, men Drive behåller äldre versioner av filerna och slängda bilder i upp till ungefär 30 dagar. Koppla från tar inte bort kopian.
   - Listorna (Privat, Jobb med flera) är desamma som i telefonappen Samtal. Den har ingen INTERNET, så launchern bär över dem med feednyckeln (action `kontaktListor`).
     Där finns bara listornas namn och Googles id på kontakterna, aldrig namn, nummer eller samtal. Familjens launchernyckel kan alltså ändra listorna men inte läsa kontakterna.
     Listorna och de missade samtalen tas bara emot från enheter som heter Niklas i Mobilkontroll (`niklasEnhet_`). Andra telefoner får inget och kan inte ändra något.
   - Niklas missade samtal går från telefonen till Niklas konto på plattan genom action `missade` (Missade.js): namn, kategori och tid, aldrig numret. De slängs när de är sedda och senast efter sju dagar. Alla med feednyckeln och delen lappar (familjens egna enheter) kan tekniskt läsa dem.
   - En misslyckad, tom eller ovanligt kort lista från Google tolkas aldrig som att kontakter är borttagna. Varje saknad kontakt kontrolleras för sig.
17. **Samtals inställningar** (`backend/Samtalval.js`, `web/samtalsida.js`, Mobilkontroll > Samtal-appen). Bara ägaren ser och ändrar. Launchern når dem med familjens feednyckel (delen lappar).
   - Telefonappen Samtal har ingen INTERNET-rätt. Den lämnar bara sina utseendeval, versionen och vilka rättigheter den har. Namn, nummer, listor och samtal tas aldrig emot, och servern släpper bara igenom kända fält.
