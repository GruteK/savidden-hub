# Savidden, hubben som Androidapp

Niklas 2026-12-27: en riktig app för hubben, som byggs och uppdateras på samma sätt som GK Launcher och Fjärrhjälp, utanför Google Play.
Webbappen finns kvar för datorn och är oförändrad där.

## Hur den hänger ihop

* **Utseendet ligger i `web/appen.js` och `web/appen.css`.** De gör ingenting i en vanlig webbläsare. Appen känns igen på `SaviddenApp/<version> text/<storlek>`
  i webbläsarnamnet. Raden längst ner, elpriset, lamporna, Välj kort och Admin går alltså att ändra utan att appen installeras om.
* **Snabb start (`Skal.java`).** Hubbens filer ligger i telefonen. Listan är `SHELL` i `web/sw.js`, så en ny fil i hubben kommer med av sig själv. En ny version
  hämtas i bakgrunden och gäller först när alla filer är på plats.
* **Kort.** Valda kort sparas i appens egen lagring. Datorns kort och knappen Layout påverkar inte appen, och tvärtom.
* **Större text.** Androids textstorlek förstorar hela sidan. Prova alltid med 1,3 och 1,5.
* **Ingen brygga.** Sidan kan inte anropa appen. Appen läser inloggningen och färgerna ur hubbens egen sida (`Skarm.lasAv`), och sidan öppnar appens
  inställningar med länken `savidden://installningar`.
* **Notiser (`Koll.java`).** Larm och morgondagens elpris, avslaget från början. Android bestämmer takten, ungefär varje halvtimme. Brandvarnarna ingår
  inte, för det är för långsamt.
* **Lås.** Fingeravtryck eller skärmlås, avslaget från början.

## Vilka som får den

Appen har bara en version, ingen Stabil och Beta. Valet görs per enhet i Mobilkontroll, under Synkas från hubben. Utan val läggs den in där launchern
står på Beta, och en enhet som redan har appen hålls uppdaterad. Fjärrhjälp (från 1.20) lägger in och uppdaterar appen när
skärmen är släckt (`backend/Savidden.js`). Ronnys platta får den aldrig. På andra telefoner: öppna hubben i webbläsaren, menyn, Hämta appen.

## Ny version av Androiddelen

1. Höj `versionCode` i `app/build.gradle`.
2. Bygg med GK Launchers nyckel. Den ligger i det privata repot gk-launcher (`signing/`) och får aldrig hamna här. Miljövariablerna är `HJALP_KEYSTORE`,
   `HJALP_KEYSTORE_LOSEN`, `HJALP_NYCKEL_ALIAS` och `HJALP_NYCKEL_LOSEN`. Kör `gradle assembleRelease testReleaseUnitTest`.
3. Lägg filen som `web/app/Savidden-<nummer>.apk` och skriv nummer och sha256 i `web/app/version.json`. Låt förra versionen ligga kvar.

Prov mot en låtsad hubb: `gradle -PprovHubb=http://10.0.2.2:8077 assembleRelease`.
