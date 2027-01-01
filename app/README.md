# Savidden, hubben som Androidapp

Niklas 2026-12-27: en riktig app för hubben, som byggs och uppdateras på samma sätt som GK Launcher och Fjärrhjälp, utanför Google Play.
Webbappen finns kvar för datorn och är oförändrad där.

## Hur den hänger ihop

* **Utseendet ligger i `web/appen.js` och `web/appen.css`.** De gör ingenting i en vanlig webbläsare. Appen känns igen på `SaviddenApp/<version> text/<storlek>`
  i webbläsarnamnet. Raden längst ner, elpriset, lamporna, Välj kort och Admin går alltså att ändra utan att appen installeras om.
* **Snabb start (`Skal.java`).** Hubbens filer ligger i telefonen. Listan är `SHELL` i `web/sw.js`, så en ny fil i hubben kommer med av sig själv. En ny version
  hämtas i bakgrunden och gäller först när alla filer är på plats.
* **När GitHub Pages står still (från 1.11).** Då hämtar appen hubbens filer direkt ur repot (`Skal.reserv`), när en nyare version har legat på main i en kvart.
  Sidan behåller sin adress, så inloggning och kort påverkas inte. Webbläsaren gör likadant (`kollaRepot` i `web/sw.js`). Backend letar efter
  appens APK på båda ställena (`saviddenVersion_`). En fil som inte står i `SHELL` hämtas alltid från Pages.
* **Kort.** Valda kort sparas i appens egen lagring. Datorns kort och knappen Layout påverkar inte appen, och tvärtom.
* **Baslayout och inställningar.** Sidan Savidden-appen under Mobilkontroll (`web/saviddensida.js`). Ägaren ställer i ordning korten i förhandsvisningen, väljer raden
  längst ner, startsida, logga och maskiner, och skickar ut allt till alla eller bara till nya installationer (`backend/Layout.js`, `appSkicka`, `appNy`, `appAngra`).
  Appen byter en gång per utskick (`kollaAppen` i `web/layout.js`), sedan gäller var och ens egna ändringar. Ett nytt val i appen läggs i `lasVal` (`web/appen.js`) och `appKolla_`.
* **Förhandsvisning på datorn.** Kortet Förhandsvisning på samma sida (`web/appvisning.js`) visar sidan i en ram i appens läge. `web/appvy.js` ger ramen appens
  namn och ett eget lager, så att datorns kort, tema och inloggning inte ändras. En ny sida i `web/` som appen visar ska ladda `appvy.js` före `appen.js`.
* **Större text.** Androids textstorlek förstorar hela sidan. Prova alltid med 1,3 och 1,5.
* **Ingen brygga.** Sidan kan inte anropa appen. Appen läser inloggningen och färgerna ur hubbens egen sida (`Skarm.lasAv`), och sidan öppnar appens
  inställningar med länken `savidden://installningar`.
* **Utskrift (från 1.7).** `web/utskrift.html` visas i appen och öppnar Androids utskriftsruta med länken `savidden://skriv-ut?papper=a4|a5|enkel&namn=...` (`Skarm.skrivUt`), med
  papper, riktning och dubbelsidigt valt. Äldre appar och knappen Öppna i webbläsaren lämnar över sidan med `Bujo.utanfor`.
* **Notiser (`Koll.java`).** Larm, morgondagens elpris och, bara för ägaren, när Ronny rapporterar fel. Avslaget från början. Android bestämmer takten, ungefär varje halvtimme.
* **Brandlarmet (`Brand.java`, `Push.java`, `backend/Brand.js`).** För alla inloggade, avslaget från början. Hubben läser varnarna varje minut och skickar push med
  hög prioritet via Firebase, som väcker en telefon i vila. Det ringer med alarmljudet, även på ljudlös, tills någon rör notisen. Kommer pushen bort visar
  `Koll` larmet i stället, inom ungefär en halvtimme. Knappen Prova brandlarmet går samma väg och visar hur lång tid det tog. Når hubben inte varnarna på en timme
  får telefonen veta det. Ett komplement till varnarna, aldrig en ersättning. Firebase-värdena ligger i hubbens Inställningar, Nycklar (`FIREBASE_NYCKEL` och
  `FIREBASE_APP`), så appen behöver inte byggas om när de byts.
* **Elen till kaninerna och frysarna (från 1.12).** Går med brandlarmets push och anmälan (fältet `el`), bara för ägaren, på från början när brandlarmet är på.
  Hubben avgör och skriver texten (`backend/Elvakt.js`).
* **Lås.** Fingeravtryck eller skärmlås, avslaget från början.

## Vilka som får den

Appen har bara en version, ingen Stabil och Beta. Den väljs per enhet i Mobilkontroll, i rutan Savidden-appen, och är urkryssad från början. Fjärrhjälp (från 1.20)
lägger in och uppdaterar appen när
skärmen är släckt (`backend/Savidden.js`). Ronnys platta får den aldrig. På andra telefoner: öppna hubben i webbläsaren, menyn, Hämta appen.

## Ny version av Androiddelen

1. Höj `versionCode` i `app/build.gradle`, pusha och öppna ändringsförslaget som **utkast** innan du bygger. Titeln ska innehålla `app 1.<nummer>`.
   Hubben läser det på GitHub och visar bygget i Mobilkontroll och i menyn (`web/appbygge.js`): utkast = byggs, inte längre utkast = byggd, sammanslaget = läggs ut.
2. Bygg med GK Launchers nyckel. Den ligger i det privata repot gk-launcher (`signing/`) och får aldrig hamna här. Miljövariablerna är `HJALP_KEYSTORE`,
   `HJALP_KEYSTORE_LOSEN`, `HJALP_NYCKEL_ALIAS` och `HJALP_NYCKEL_LOSEN`. Kör `gradle assembleRelease testReleaseUnitTest`.
3. Lägg filen som `web/app/Savidden-<nummer>.apk` och skriv nummer och sha256 i `web/app/version.json`. Låt förra versionen ligga kvar.
4. Pusha, ta bort utkastläget och slå ihop. Blir bygget inte av: stäng förslaget, annars står det kvar som pågående.

Prov mot en låtsad hubb: `gradle -PprovHubb=http://10.0.2.2:8077 assembleRelease`.
